import { Module } from "@nestjs/common";
import { EventBusModule } from "../event-bus/event-bus.module.js";
import { KnowledgeModule } from "../../infrastructure/knowledge/knowledge.module.js";
import { PlayerProfilerService } from "./player-profiler.service.js";

@Module({
  imports: [EventBusModule, KnowledgeModule],
  providers: [PlayerProfilerService],
  exports: [PlayerProfilerService],
})
export class ProfilerModule {}
