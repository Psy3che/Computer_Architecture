import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import react from '@astrojs/react';
import { LikeC4VitePlugin } from 'likec4/vite-plugin';

export default defineConfig({
  site: 'https://psy3che.github.io',
  base: '/Computer_Architecture',
  vite: { plugins: [LikeC4VitePlugin({})] },
  integrations: [
    starlight({
      title: 'Ticket Flash Sale',
      description: 'University of Debrecen • Software Architecture Design',
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/Psy3che/Computer_Architecture' }],
      customCss: ['./src/styles/custom.css'],
      sidebar: [
        { label: 'Requirements', items: [{ label: 'Case Study', slug: 'requirements/case-study' }, { label: 'Software Requirements Specification', slug: 'requirements/ticket_srs' }] },
        { label: 'Architecture', items: [{ label: 'Architectural Characteristics', slug: 'architecture/ac' }, { label: 'Architecturally Significant Requirements', slug: 'architecture/asr' }, { label: 'Selected Architecture Style', slug: 'architecture/as' }, { label: 'Full Architecture Design', slug: 'architecture/design' }, { label: 'Scalability, Synchronization & Concurrency', slug: 'architecture/scalability-and-consistency' }, { label: 'Load Testing Plan', slug: 'architecture/load-testing' }] },
        { label: 'Diagrams', items: [{ label: 'System Context', slug: 'diagrams/system-context' }, { label: 'Container Diagram', slug: 'diagrams/container' }, { label: 'Concurrency & Data Flow', slug: 'diagrams/flows' }] },
        { label: 'Decision Records', items: [{ label: 'ADR-0001 · Original Selection', slug: 'adrs/01-architecture-style' }, { label: 'ADR-0002 · Redis Streams', slug: 'adrs/02-message-broker' }, { label: 'ADR-0003 · Redis Inventory Authority', slug: 'adrs/03-inventory-authority' }] },
      ],
    }),
    react(),
  ],
});
