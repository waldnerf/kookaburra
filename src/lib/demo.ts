import type { DeckItem } from './types';

// Dev/QA fixtures (NEXT_PUBLIC_DEMO_MODE=1). Not shipped behaviour.
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const mk = (i: number, o: Partial<DeckItem>): DeckItem => ({
  article_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  url: `https://example.com/story-${i}`, title: '', lead: '', publisher: 'Example Wire', publisher_domain: 'example.com',
  favicon_url: null, image_url: null, published_at: ago(i), content_format: 'breaking_news',
  topic_weights: {}, score: 0, slot_kind: i % 5 === 0 ? 'explore' : 'exploit', position: i, ...o,
});

export const DEMO_DECK: DeckItem[] = [
  mk(1, { title: 'Open-weight 70B model tops coding benchmarks under a permissive license', publisher: 'Hugging Face', lead: 'The release ships base and instruct weights, a 128k context window and new highs on SWE-bench Verified. Early testers report strong tool-calling and a licence that allows commercial use without a user cap.', topic_weights: { foundation_models: 1, open_source_ecosystem: 1, ai_coding_devex: 0.67 } }),
  mk(2, { title: 'Speculative decoding with learned draft heads cuts serving latency 2.4x', publisher: 'arXiv cs.LG', content_format: 'paper', lead: 'We introduce draft heads trained jointly with the target model, raising accepted tokens per step without quality loss in vLLM.', topic_weights: { inference_systems: 1, foundation_models: 0.33 } }),
  mk(3, { title: 'EU publishes code of practice for general-purpose AI model providers', publisher: 'Ars Technica', lead: 'Providers must document training data summaries and systemic-risk evaluations by the August deadline.', topic_weights: { ai_regulation_policy: 1, ai_governance_safety: 0.67 } }),
  mk(4, { title: 'Humanoid startup raises $120M Series B at a $1.1B valuation', publisher: 'TechCrunch', lead: 'Funds a new VLA training cluster and a pilot with two logistics customers.', topic_weights: { ai_funding_ma: 1, robotics_embodied_ai: 1, chips_compute_infra: 0.33 } }),
  mk(5, { title: 'Why agent evals need a control plane, not another benchmark', publisher: 'Simon Willison', content_format: 'opinion', lead: 'Benchmarks measure capability; production needs observability, approvals and rollback.', topic_weights: { agentic_workflows: 1, ai_governance_safety: 0.67 }, slot_kind: 'explore' }),
  mk(6, { title: 'Prompt injection toolkit chains MCP servers to exfiltrate secrets', publisher: 'VentureBeat', lead: 'Researchers show a cross-server attack that bypasses per-tool approvals.', topic_weights: { cybersecurity_ai: 1, agentic_workflows: 0.67 } }),
  mk(7, { title: 'New video model generates 60-second clips with consistent characters', publisher: 'Import AI', lead: 'Character memory modules keep faces and clothing stable across scene cuts.', topic_weights: { multimodal_media_gen: 1 } }),
];

export const DEMO_BODY =
  'Demo body text. In production this is the stored full_body (up to 7,000 chars) scraped by Pipeline 2.\n\nThe release ships base and instruct weights, a 128k context window and new highs on SWE-bench Verified. Early testers report strong tool-calling.\n\n' +
  'Second paragraph of the demo article to make the bottom sheet scroll. '.repeat(40);
