import { Module } from "@nestjs/common";
import { EventBusModule } from "../event-bus/event-bus.module.js";
import { KnowledgeModule } from "../../infrastructure/knowledge/knowledge.module.js";
import { ProgressionAdvisorService } from "./progression-advisor.service.js";

/**
 * O advisor de progressão: assina a telemetria e o perfil, consulta o
 * registro de jogos (carregado da wiki no boot) e publica recomendações.
 */
@Module({
  imports: [EventBusModule, KnowledgeModule],
  providers: [ProgressionAdvisorService],
  exports: [ProgressionAdvisorService],
})
export class AdvisorModule {}
