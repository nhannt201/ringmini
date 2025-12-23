export interface ChatSettings {
  id?: number;
  template?: string | null;
  result_limit?: number | null;
  score_threshold?: number | null;
  model?: string | null;
  model_secondary?: string | null;
  model_switch_threshold?: number | null;
  max_question_length?: number | null;
  no_results_message?: string | null;
  public_primary_collection?: string | null;
  // semantic tuning
  semantic_batch_size?: number | null;
  semantic_threshold?: number | null;
  semantic_promp_threshold?: number | null;
  promp_fallback_enabled?: number | null;
  promp_fallback_message?: string | null;
  promp_model?: string | null;
  promp_template?: string | null;
  // camelCase aliases for compatibility
  semanticBatchSize?: number | null;
  semanticThreshold?: number | null;
  semanticPrompThreshold?: number | null;
  prompFallbackEnabled?: number | null;
  prompFallbackMessage?: string | null;
  prompModel?: string | null;
  prompTemplate?: string | null;
  // two-stage semantic filtering
  semantic_content_threshold?: number | null;
  semantic_require_content_match?: number | null;
  semanticContentThreshold?: number | null;
  semanticRequireContentMatch?: number | null;
  // fallback to direct LLM when no search results

}

export default ChatSettings;
