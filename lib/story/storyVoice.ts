import { getPersona } from "@/lib/generation/personas";

// The voices proven in the narrated marathon programs. A Story or Five Things
// video picks one of them from its source hash, so different videos rotate
// voices while re-rendering the same video keeps its voice.
export const STORY_VOICE_ROTATION = [
  "echo-sage", "sage-harlan", "luna-vale", "orion-reed", "riley-knox", "elena-park",
  "nova-quinn", "grant-ivey", "talia-stone", "kai-lennox", "amara-sol", "miles-carter"
] as const;

export function storyPersona(sourceHash: string) {
  const index = parseInt(sourceHash.slice(0, 8), 16) % STORY_VOICE_ROTATION.length;
  const persona = getPersona(STORY_VOICE_ROTATION[Number.isFinite(index) ? index : 0]);
  return { personaId: persona.id, personaName: persona.name };
}
