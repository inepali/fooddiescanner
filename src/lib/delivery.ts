// Delivery presets: the same voice and script, performed differently. These map
// to ElevenLabs voice settings. Kept separate so the browser can import it.

export const DELIVERIES = {
  // No settings sent: ElevenLabs uses the ones saved on the voice, so a clone sounds like it does on elevenlabs.io.
  original: {
    label: "As cloned",
    settings: null,
  },
  natural: {
    label: "Natural",
    settings: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true },
  },
  expressive: {
    label: "Expressive",
    settings: { stability: 0.3, similarity_boost: 0.75, style: 0.5, use_speaker_boost: true },
  },
  steady: {
    label: "Steady",
    settings: { stability: 0.8, similarity_boost: 0.75, style: 0, use_speaker_boost: true },
  },
  // Faster and livelier, about 10% quicker (can pull a script under one minute) than normal speech.
  punchy: {
    label: "Punchy (faster; check the video stays past 1 minute)",
    settings: { stability: 0.35, similarity_boost: 0.8, style: 0.35, use_speaker_boost: true, speed: 1.1 },
  },
} as const;
export type Delivery = keyof typeof DELIVERIES;
export const DEFAULT_DELIVERY: Delivery = "original";

export function parseDelivery(v: unknown): Delivery {
  return typeof v === "string" && v in DELIVERIES ? (v as Delivery) : DEFAULT_DELIVERY;
}
