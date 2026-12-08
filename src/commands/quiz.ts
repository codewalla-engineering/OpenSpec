import type { Command } from 'commander';

export interface QuizCommandOptions {
  change?: string;
  recordPass?: boolean;
  score?: number;
  attempt?: number;
  questionCount?: number;
  claimed?: boolean;
  schema?: string;
  json?: boolean;
  store?: string;
  storePath?: string;
}

/**
 * Top-level `openspec quiz` — records a comprehension pass the same way as
 * `openspec instructions apply --record-comprehension-pass`.
 */
export function registerQuizCommand(program: Command): void {
  program
    .command('quiz')
    .description('Record a comprehension quiz pass for a change')
    .option('--change <id>', 'Change name')
    .option('--record-pass', 'Record a quiz pass')
    .option('--score <percent>', 'Score percentage (0-100)', parseInt)
    .option('--attempt <n>', 'Quiz attempt number', parseInt)
    .option('--question-count <n>', 'Number of quiz questions taken', parseInt)
    .option('--claimed', 'Record the pass as agent-claimed (unverified); required for agent callers')
    .option('--schema <name>', 'Schema override (auto-detected from config.yaml)')
    .option('--json', 'Output as JSON')
    .option('--store <id>', "Store id to use as the OpenSpec root (a store is a standalone OpenSpec repo you've registered)")
    .action(async (options: QuizCommandOptions) => {
      if (!options.recordPass) {
        if (options.json) {
          console.log(
            JSON.stringify({
              error: 'Only --record-pass is supported',
              usage:
                'openspec quiz --change <name> --record-pass --score <percent> [--attempt <n>] [--question-count <n>]',
            })
          );
        } else {
          console.error(
            'Only --record-pass is supported. Use: openspec quiz --change <name> --record-pass --score <percent>'
          );
        }
        process.exitCode = 1;
        return;
      }

      const { applyInstructionsCommand } = await import('./workflow/instructions.js');
      await applyInstructionsCommand({
        change: options.change,
        schema: options.schema,
        json: options.json,
        store: options.store,
        storePath: options.storePath,
        recordComprehensionPass: true,
        score: options.score,
        attempt: options.attempt,
        questionCount: options.questionCount,
        claimed: options.claimed,
      });
    });
}
