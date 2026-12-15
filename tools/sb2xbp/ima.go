package main

import (
	"encoding/binary"
	"errors"
)

// IMA ADPCM quantizer step and index tables.
var imaSteps = [...]int{
	7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31,
	34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143,
	157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658,
	724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024,
	3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899,
	15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
}

type predictor struct{ value, index int }

// Block decoding repeatedly visits the same 89 step sizes and 16 codes.
// Precompute their signed deltas and the next step index once per worker.
type imaTransition struct{ delta, index int }

var imaTransitions = func() (table [len(imaSteps)][16]imaTransition) {
	adjust := [8]int{-1, -1, -1, -1, 2, 4, 6, 8}
	for i, step := range imaSteps {
		for code := range table[i] {
			delta := step >> 3
			if code&1 != 0 {
				delta += step >> 2
			}
			if code&2 != 0 {
				delta += step >> 1
			}
			if code&4 != 0 {
				delta += step
			}
			if code&8 != 0 {
				delta = -delta
			}
			table[i][code] = imaTransition{delta, max(0, min(len(imaSteps)-1, i+adjust[code&7]))}
		}
	}
	return table
}()

func (p *predictor) next(code byte) int {
	t := imaTransitions[p.index][code]
	p.value = max(-32768, min(32767, p.value+t.delta))
	p.index = t.index
	return p.value
}

func decodeIMA(data []byte, channels, align, perBlock, frames, rate int) ([]byte, error) {
	le := binary.LittleEndian
	pcm := make([]byte, 44, 44+len(data)*4)
	if perBlock == 0 {
		perBlock = 1 + 2*(align-4*channels)/channels
	}
	for len(data) > 0 {
		block := data[:min(len(data), align)]
		data = data[len(block):]
		if len(block) < 4*channels {
			return nil, errors.New("short ADPCM block")
		}
		var state [2]predictor
		for c := range channels {
			p := block[c*4:]
			state[c] = predictor{int(int16(le.Uint16(p))), min(88, int(p[2]))}
			pcm = append(pcm, p[:2]...)
		}
		payload := block[channels*4:]
		n := min(perBlock-1, len(payload)*2/channels)
		if channels == 1 {
			for i := 0; i < n; i++ {
				code := payload[i/2] >> uint(4*(i%2)) & 15
				pcm = le.AppendUint16(pcm, uint16(state[0].next(code)))
			}
			continue
		}
		// WAVE groups eight samples for each channel into four-byte runs.
		for i := 0; i < n; i++ {
			for c := range channels {
				pos := (i/8*channels+c)*4 + i%8/2
				if pos >= len(payload) {
					return nil, errors.New("incomplete ADPCM channel")
				}
				code := payload[pos] >> uint(4*(i%2)) & 15
				pcm = le.AppendUint16(pcm, uint16(state[c].next(code)))
			}
		}
	}
	stride := channels * 2
	if frames > 0 && frames < (len(pcm)-44)/stride {
		pcm = pcm[:44+frames*stride]
	}
	copy(pcm, "RIFF")
	le.PutUint32(pcm[4:], uint32(len(pcm)-8))
	copy(pcm[8:], "WAVEfmt ")
	le.PutUint32(pcm[16:], 16)
	le.PutUint16(pcm[20:], 1)
	le.PutUint16(pcm[22:], uint16(channels))
	le.PutUint32(pcm[24:], uint32(rate))
	le.PutUint32(pcm[28:], uint32(rate*stride))
	le.PutUint16(pcm[32:], uint16(stride))
	le.PutUint16(pcm[34:], 16)
	copy(pcm[36:], "data")
	le.PutUint32(pcm[40:], uint32(len(pcm)-44))
	return pcm, nil
}
