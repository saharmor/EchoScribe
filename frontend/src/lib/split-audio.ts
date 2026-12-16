import {
  AudioSampleSink, BlobSource, BufferTarget, EncodedAudioPacketSource, EncodedPacketSink,
  FLAC, FlacOutputFormat, Input, MP3, MP4, Mp3OutputFormat, Mp4OutputFormat, OGG,
  OggOutputFormat, Output, QTFF, WAVE, WEBM, WavOutputFormat,
  type AudioCodec, type EncodedPacket, type InputAudioTrack,
} from "mediabunny"

function container(codec: AudioCodec) {
  if (codec === "mp3") return { format: new Mp3OutputFormat(), extension: "mp3", type: "audio/mpeg" }
  if (codec === "opus" || codec === "vorbis") {
    return { format: new OggOutputFormat(), extension: "ogg", type: "audio/ogg" }
  }
  if (codec === "flac") return { format: new FlacOutputFormat(), extension: "flac", type: "audio/flac" }
  const wav = new WavOutputFormat()
  if (wav.getSupportedAudioCodecs().includes(codec)) {
    return { format: wav, extension: "wav", type: "audio/wav" }
  }
  return { format: new Mp4OutputFormat(), extension: "m4a", type: "audio/mp4" }
}

// Decode only a few seconds near the cut. Packet copying also works in browsers
// without a decoder for the input, so pause detection is best-effort.
async function findCut(track: InputAudioTrack, packets: EncodedPacket[]) {
  const end = packets[packets.length - 1].timestamp
  const start = Math.max(end - 8, (packets[0].timestamp + end) / 2)
  let cut = end
  try {
    if (!(await track.canDecode())) return packets.length
    let energy = 0
    let count = 0
    let windowStart = start
    let quietest = Infinity
    for await (const sample of new AudioSampleSink(track).samples(start, end)) {
      try {
        const data = new Float32Array(sample.numberOfFrames * sample.numberOfChannels)
        sample.copyTo(data, { planeIndex: 0, format: "f32" })
        for (const value of data) energy += value * value
        count += data.length
        const time = sample.timestamp + sample.duration
        if (time - windowStart >= 0.2) {
          if (energy / count <= quietest) {
            quietest = energy / count
            cut = (windowStart + time) / 2
          }
          energy = count = 0
          windowStart = time
        }
      } finally {
        sample.close()
      }
    }
  } catch {
    return packets.length
  }
  const index = packets.findIndex((packet) => packet.timestamp >= cut)
  return index > 0 ? index : packets.length
}

export async function splitAudio(file: File, maxBytes: number): Promise<File[]> {
  const input = new Input({
    source: new BlobSource(file),
    formats: [MP4, QTFF, WEBM, WAVE, OGG, FLAC, MP3],
  })
  const parts: File[] = []
  try {
    const track = await input.getPrimaryAudioTrack()
    const codec = await track?.getCodec()
    const decoderConfig = await track?.getDecoderConfig()
    if (!track || !codec || !decoderConfig) {
      throw new Error("No supported audio track was found in this recording.")
    }

    // File formats like M4A need a new header, sample table and time origin
    // for each part. Keep the encoded packets intact to avoid quality loss.
    const append = async (packets: EncodedPacket[]): Promise<void> => {
      const { format, extension, type } = container(codec)
      const output = new Output({ format, target: new BufferTarget() })
      const source = new EncodedAudioPacketSource(codec)
      output.addAudioTrack(source, { decoderConfig })
      await output.start()
      const offset = packets[0].timestamp
      for (const [index, packet] of packets.entries()) {
        // A long chain of immediately resolved writes can block rendering.
        if (index % 4096 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
        await source.add(packet.clone({ timestamp: packet.timestamp - offset }))
      }
      await output.finalize()
      const buffer = output.target.buffer
      if (!buffer?.byteLength) throw new Error("Could not extract audio from this recording.")
      // Container overhead varies. Always check the finished file, even for VBR audio.
      if (buffer.byteLength > maxBytes) {
        if (packets.length < 2) throw new Error("This recording cannot be split into small enough parts.")
        const midpoint = Math.floor(packets.length / 2)
        await append(packets.slice(0, midpoint))
        await append(packets.slice(midpoint))
        return
      }
      parts.push(new File([buffer], `part-${parts.length + 1}.${extension}`, { type }))
    }

    const packets: EncodedPacket[] = []
    let bytes = 0
    for await (const packet of new EncodedPacketSink(track).packets()) {
      // Leave space for container metadata and bound the length of low-bitrate parts.
      const full = bytes + packet.byteLength > maxBytes * 0.95
      if (packets.length && (full || packet.timestamp - packets[0].timestamp >= 30 * 60)) {
        const cut = await findCut(track, packets)
        await append(packets.splice(0, cut))
        bytes = packets.reduce((sum, p) => sum + p.byteLength, 0)
      }
      packets.push(packet)
      bytes += packet.byteLength
    }
    if (packets.length) await append(packets)
    if (!parts.length) throw new Error("This recording contains no audio.")
    return parts
  } finally {
    input.dispose()
  }
}
