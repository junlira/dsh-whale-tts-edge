import { type ProviderAdapter } from '../types.js';
/**
 * OpenAI-compatible local Qwen3-TTS adapter.
 *
 * The sidecar must expose `POST /v1/audio/speech` and return raw WAV/MP3 bytes.
 * vLLM-Omni and a small FastAPI wrapper both satisfy this; the official Gradio
 * demo does not, so wrap it or use vLLM-Omni for the plugin.
 */
export declare const qwenLocalAdapter: ProviderAdapter;
