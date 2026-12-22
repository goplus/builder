/** Waveform points of the first channel, in the shape `WaveformDisplay` draws. */
export function getWaveformData(audioBuffer: AudioBuffer) {
  const scale = 5
  const channelData = audioBuffer.getChannelData(0)

  // First, we group the data into blocks by a fixed block size of 128 samples
  // to match the behavior of the recorder.
  // TODO: This could potentially be optimized by some math, or just ommitted
  const preProcessedData = new Array<number>(Math.floor(channelData.length / 128))
  for (let i = 0; i < preProcessedData.length; i++) {
    let sum = 0
    for (let j = 0; j < 128; j++) {
      sum += Math.abs(channelData[i * 128 + j])
    }
    preProcessedData[i] = sum / 128
  }

  // We want the final waveform to have a length of about 80 points.
  const targetPointLength = 80
  // We use floor(x / 20) * 20 to make the block size a multiple of 20.
  // Thus it changes less frequently and the waveform is more stable.
  const blockSize = Math.max(Math.floor(preProcessedData.length / targetPointLength / 20) * 20, 10)

  // We then calculate the average of each block and scale it.
  const points = new Array<number>(Math.floor(preProcessedData.length / blockSize))
  for (let i = 0; i < points.length; i++) {
    let sum = 0
    for (let j = 0; j < blockSize; j++) {
      sum += preProcessedData[i * blockSize + j]
    }
    points[i] = (sum / blockSize) * scale
  }
  return {
    data: points,
    paddingRight: (preProcessedData.length % blockSize) / blockSize / points.length
  }
}
