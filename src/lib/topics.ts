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

/** One-line scope per topic, shown on the hot-start picker. */
export const TOPIC_BLURBS: Record<TopicKey, string> = {
  foundation_models: 'New LLM and multimodal releases, benchmarks, capabilities',
  agentic_workflows: 'Autonomous agents, tool use, MCP, multi-agent systems',
  inference_systems: 'Serving, quantization, latency and cost of running models',
  ai_coding_devex: 'AI code editors, coding agents, testing, dev tooling',
  rag_knowledge_graphs: 'Retrieval, embeddings, vector databases, knowledge graphs',
  enterprise_ai_roi: 'Real deployments, case studies, change management, ROI',
  ai_governance_safety: 'Guardrails, evals, red-teaming, alignment, control',
  ai_regulation_policy: 'EU AI Act, export controls, copyright, government policy',
  chips_compute_infra: 'GPUs, accelerators, foundries, data centers, power',
  open_source_ecosystem: 'Open-weight models, licences, local inference, frameworks',
  robotics_embodied_ai: 'Humanoids, VLA models, autonomous vehicles, physical AI',
  multimodal_media_gen: 'Image, video, audio and 3D generation',
  ai_funding_ma: 'Funding rounds, acquisitions, acqui-hires, valuations',
  cybersecurity_ai: 'AI offence and defence, prompt injection, vulnerability research',
  scientific_ai: 'AI for biology, drug discovery, materials, climate, maths',
};

export const FORMAT_BLURBS: Record<ContentFormat, string> = {
  breaking_news: 'Fast news as it happens',
  deep_analysis: 'Longer explainers and deep dives',
  paper: 'Research papers',
  opinion: 'Essays and commentary',
};

export const MIN_ONBOARDING_TOPICS = 3;
