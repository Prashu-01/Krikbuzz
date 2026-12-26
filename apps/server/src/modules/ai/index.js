/**
 * AI module boundary (Deferred — Step 7)
 * Houses async ball commentary, grounded "Ask the Match", and the pluggable
 * chat moderation adapter used by Step 6.
 */
export {
  moderateChatMessage,
  setModerationAdapter,
  resetModerationAdapter,
  ModerationUnavailableError,
} from './moderation.js';
export { aiRouter } from './router.js';
export { answerMatchQuestion } from './ask.js';
export {
  generateBallCommentary,
  isLlmConfigured,
  LlmProviderError,
  moderateTextWithLlm,
  phraseGroundedAnswer,
} from './llm.js';
export const moduleName = 'ai';
