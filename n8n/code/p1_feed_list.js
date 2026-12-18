// Pipeline 1 / Feed List: one item per feed. Edit here (or in the built JSON) to add feeds.
// Optional fallback_urls (https only) are tried in order if the primary fails or parses to zero items.
// URLs flagged "unconfirmed" in n8n/README.md could not be verified (no network at build time).
const FEEDS = [
  { feed_id: 'hf_papers', publisher: 'Hugging Face Daily Papers', publisher_domain: 'huggingface.co', url: 'https://jamesg.blog/hf-papers.xml', fallback_urls: ['https://papers.takara.ai/api/feed'] },
  { feed_id: 'openai', publisher: 'OpenAI', publisher_domain: 'openai.com', url: 'https://openai.com/news/rss.xml' },
  { feed_id: 'anthropic', publisher: 'Anthropic', publisher_domain: 'anthropic.com', url: 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_anthropic_news.xml', fallback_urls: ['https://travino.github.io/feeds/feed_anthropic.xml'] },
  { feed_id: 'deepmind', publisher: 'Google DeepMind', publisher_domain: 'deepmind.google', url: 'https://deepmind.google/blog/rss.xml' },
  { feed_id: 'hacker_news', publisher: 'Hacker News', publisher_domain: 'news.ycombinator.com', domain_from_link: true, url: 'https://hnrss.org/newest?q=AI+OR+LLM&points=100' },
  { feed_id: 'techcrunch_ai', publisher: 'TechCrunch', publisher_domain: 'techcrunch.com', url: 'https://techcrunch.com/category/artificial-intelligence/feed/' },
  { feed_id: 'venturebeat_ai', publisher: 'VentureBeat', publisher_domain: 'venturebeat.com', url: 'https://venturebeat.com/category/ai/feed/' },
  { feed_id: 'ars_ai', publisher: 'Ars Technica', publisher_domain: 'arstechnica.com', url: 'https://arstechnica.com/ai/feed/' },
  { feed_id: 'simon_willison', publisher: 'Simon Willison', publisher_domain: 'simonwillison.net', url: 'https://simonwillison.net/atom/everything/' },
  { feed_id: 'verge_ai', publisher: 'The Verge', publisher_domain: 'theverge.com', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml' },
  { feed_id: 'wired_ai', publisher: 'Wired', publisher_domain: 'wired.com', url: 'https://www.wired.com/feed/tag/ai/latest/rss' },
  { feed_id: 'mit_tr_ai', publisher: 'MIT Technology Review', publisher_domain: 'technologyreview.com', url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed' },
  { feed_id: 'import_ai', publisher: 'Import AI', publisher_domain: 'importai.substack.com', url: 'https://importai.substack.com/feed' },
];
return FEEDS.map((f) => ({ json: { ...f, max_items: 15 } }));
