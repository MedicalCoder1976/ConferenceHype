// Checks every Hematology Marathon narrative file: it must parse as a Story,
// name a known persona, and run about five minutes.
//   npx tsx scripts/ash-marathon/check-narratives.ts [date]
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { parsePreparedStory } from "@/lib/story/preparedStory";
import { getPersona } from "@/lib/generation/personas";
import { assertCleanNarration } from "@/lib/media/narrationText";
import { NARRATIVES_DIR, PROGRAM_BLOCKS, programFiles } from "./programs";

const dates = process.argv[2] ? [process.argv[2]] : existsSync(NARRATIVES_DIR) ? readdirSync(NARRATIVES_DIR).sort() : [];
let failures = 0;
for (const date of dates) {
  for (const block of PROGRAM_BLOCKS) {
    const files = programFiles(date, block);
    if (!files.length) continue;
    let seconds = 0;
    const personas: string[] = [];
    for (const file of files) {
      try {
        const { personaId, ...input } = JSON.parse(readFileSync(file, "utf8"));
        if (!personaId || getPersona(personaId).id !== personaId) throw new Error(`unknown personaId ${personaId}`);
        const story = parsePreparedStory(input);
        for (const card of story.cards) assertCleanNarration(card.script);
        // On air: the narration at the measured pace plus the ~20 s notice card
        // (no transition or closing card in marathon segments).
        seconds += story.spokenWords / 1.95 + 22;
        if (personas.at(-1) === personaId) throw new Error(`same voice as the previous segment (${personaId})`);
        personas.push(personaId);
      } catch (error) {
        failures += 1;
        console.error(`${file}: ${error instanceof Error ? error.message : error}`);
      }
    }
    console.log(`${date} ${block}: ${files.length} segments, about ${Math.round(seconds / 60)} min, voices: ${[...new Set(personas)].join(", ")}`);
  }
}
if (failures) process.exit(1);
