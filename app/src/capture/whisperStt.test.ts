// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createWhisperStt, SAME_ORIGIN_WHISPER, WHISPER_SAMPLE_RATE } from './whisperStt';
import { FIXTURE_SPEECH_WAV_BASE64 } from './fixtureSpeechWav';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// Real on-device STT: these tests run the actual whisper-tiny.en model on a
// real speech clip. No mocks: if transcription breaks, they fail. Node has no
// AudioContext, so the test decodes the WAV fixture itself and drives
// transcribeSamples - the same code path the browser adapter uses after
// decodeAudioData.

function decodeWavPcm16Mono(buf: Buffer): { samples: Float32Array; rate: number } {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const channels = dv.getUint16(22, true);
  const rate = dv.getUint32(24, true);
  const bits = dv.getUint16(34, true);
  if (bits !== 16) throw new Error('fixture must be PCM16');
  let off = 12; let dataOff = 44; let dataLen = buf.length - 44;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const sz = dv.getUint32(off + 4, true);
    if (id === 'data') { dataOff = off + 8; dataLen = sz; break; }
    off += 8 + sz;
  }
  const n = Math.floor(dataLen / 2 / channels);
  const mono = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < channels; c++) s += dv.getInt16(dataOff + (i * channels + c) * 2, true) / 32768;
    mono[i] = s / channels;
  }
  return { samples: mono, rate };
}

describe('whisper on-device STT adapter', () => {
  it('declares itself real and on-device, and model assets stay same-origin', () => {
    const stt = createWhisperStt();
    expect(stt.mock).toBe(false);
    expect(stt.sendsMediaOffDevice).toBe(false);
    expect(SAME_ORIGIN_WHISPER.localModelPath.startsWith('/')).toBe(true);
    expect(SAME_ORIGIN_WHISPER.localModelPath).not.toMatch(/https?:/);
  });

  it('actually transcribes real speech', async () => {
    const { samples, rate } = decodeWavPcm16Mono(Buffer.from(FIXTURE_SPEECH_WAV_BASE64, 'base64'));
    expect(rate).toBe(WHISPER_SAMPLE_RATE);
    const stt = createWhisperStt({ localModelPath: path.join(HERE, '../../public/stt/') });
    const transcript = await stt.transcribeSamples(samples);
    expect(transcript.mock).toBe(false);
    expect(transcript.provider).toContain('on-device');
    expect(transcript.text.toLowerCase()).toMatch(/ask(ed)? not|ask not/);
    expect(transcript.text.toLowerCase()).toContain('fellow americans');
  }, 300_000);

  it('returns empty text for silence rather than inventing speech', async () => {
    const stt = createWhisperStt({ localModelPath: path.join(HERE, '../../public/stt/') });
    const transcript = await stt.transcribeSamples(new Float32Array(WHISPER_SAMPLE_RATE * 2));
    expect(transcript.text.trim().length).toBeLessThan(20);
  }, 300_000);
});
