// Single source of truth (mirrors CLAUDE.md, supabase/migrations/001, n8n/, evals/). Do not rename or reorder.
export const TOPIC_KEYS = [
  'foundation_models', 'agentic_workflows', 'inference_systems', 'ai_coding_devex',
  'rag_knowledge_graphs', 'enterprise_ai_roi', 'ai_governance_safety', 'ai_regulation_policy',
  'chips_compute_infra', 'open_source_ecosystem', 'robotics_embodied_ai', 'multimodal_media_gen',
  'ai_funding_ma', 'cybersecurity_ai', 'scientific_ai',
] as const;

export type TopicKey = (typeof TOPIC_KEYS)[number];

export const TOPIC_LABELS: Record<TopicKey, string> = {
  foundation_models: 'Foundation Models',
  agentic_workflows: 'Agents',
  inference_systems: 'Inference',
  ai_coding_devex: 'AI Coding',
  rag_knowledge_graphs: 'RAG & Graphs',
  enterprise_ai_roi: 'Enterprise ROI',
  ai_governance_safety: 'Safety & Governance',
  ai_regulation_policy: 'Policy',
  chips_compute_infra: 'Chips & Compute',
  open_source_ecosystem: 'Open Source',
  robotics_embodied_ai: 'Robotics',
  multimodal_media_gen: 'Media Gen',
  ai_funding_ma: 'Funding & M&A',
  cybersecurity_ai: 'Security',
  scientific_ai: 'Science',
};

export const CONTENT_FORMATS = ['breaking_news', 'deep_analysis', 'paper', 'opinion'] as const;
export type ContentFormat = (typeof CONTENT_FORMATS)[number];
export const FORMAT_LABELS: Record<ContentFormat, string> = {
  breaking_news: 'Breaking', deep_analysis: 'Analysis', paper: 'Paper', opinion: 'Opinion',
};

export const isTopicKey = (k: string): k is TopicKey => (TOPIC_KEYS as readonly string[]).includes(k);
