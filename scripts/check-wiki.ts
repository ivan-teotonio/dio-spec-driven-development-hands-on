import { validateWiki, WikiValidationError } from "../src/infrastructure/knowledge/knowledge-loader.js";

try {
  const { games, pages } = validateWiki();
  console.log(
    `check:wiki — ${pages} páginas de entidade em ${games.length} jogo(s) com schema completo ✓`,
  );
} catch (error) {
  if (error instanceof WikiValidationError) {
    console.error(
      `check:wiki — ${error.failures.length} problema(s):\n${error.failures.join("\n")}`,
    );
    process.exit(1);
  }
  throw error;
}
