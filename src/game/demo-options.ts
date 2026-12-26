import { DEFAULT_GAME } from "../domain/events/game-events.js";

export interface DemoOptions {
  game: string;
  fita: string;
  speed: number;
}

function argValue(
  args: readonly string[],
  key: string,
  fallback: string,
): string {
  const found = args.find(
    (arg) => arg.startsWith(`--${key}=`) || arg.startsWith(`${key}=`),
  );
  return found === undefined ? fallback : found.split("=").slice(1).join("=");
}

/** Interpreta `npm run demo -- jogo=<slug> fita=<perfil> speed=<n>`. */
export function parseDemoArgs(args: readonly string[]): DemoOptions {
  return {
    game: argValue(args, "jogo", DEFAULT_GAME),
    fita: argValue(args, "fita", "casual"),
    speed: Number(argValue(args, "speed", "1")),
  };
}
