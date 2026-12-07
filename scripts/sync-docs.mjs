import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

const docs = [
  ['software_requirements_specification.md','requirements/ticket_srs.md','Software Requirements Specification'],
  ['software_architecture_design.md','architecture/design.md','Full Software Architecture Design'],
  ['ADR-0001-architectural-pattern-selection.md','adrs/01-architecture-style.md','ADR-0001 — Original Architecture Selection'],
  ['ADR-0002-message-broker-selection.md','adrs/02-message-broker.md','ADR-0002 — Redis Streams'],
  ['ADR-0003-redis-inventory-authority.md','adrs/03-inventory-authority.md','ADR-0003 — Redis Inventory Authority'],
  ['load_testing_plan.md','architecture/load-testing.md','Load Testing Plan'],
];
const routes = Object.fromEntries(docs.map(([file, dest]) => [file, '/Computer_Architecture/' + dest.replace(/\.md$/, '') + '/']));
// Remove any locally generated legacy defense page before building.
await rm('src/content/docs/defense/architecture-defense.md', { force: true });
const charts = [];
const diagramTitles = ["CQRS Read/Write Flow","Logical Architecture","Concurrent Purchase — Last Ticket","Worker Lifecycle","Order Lifecycle","Data Synchronization","Deployment and Scalability"];
for (const [source, dest, title] of docs) {
  let body = await readFile(source, 'utf8');
  body = body.replace(/^# .+\r?\n/, '');
  if (source.startsWith('ADR-0001') || source.startsWith('ADR-0002')) body = '**Historical decision:** [ADR-0003](/Computer_Architecture/adrs/03-inventory-authority/) supersedes the inventory authority and persistence boundary. Original record retained below.\n\n' + body;
  // Starlight provides a heading-based on-page table of contents.
  if(source==='software_requirements_specification.md') body=body.replace(/## Table of Contents[\s\S]*?<!-- TOC -->\s*/, '');
  body = body.replace(/\]\(([^)#]+\.md)(#[^)]*)?\)/g,(m,file,anchor='') => routes[file] ? ']('+routes[file]+anchor+')' : m);
  body = body.replace(/\$([^$\n]+)\$/g, (m, formula) => formula.replace(/\\text\{([^}]+)\}/g,' $1').replace(/\\%/g,'%').replace(/P_\{99\}/g,'P99').replace(/\\,/g,' '));
  body=body.replace(/```mermaid\s*\n([\s\S]*?)```(?:\s*\n\n\*\*Purpose:\*\* ([^\n]+)\n\n\*\*How it works:\*\* ([^\n]+))?/g, (m, graph, purpose, operations) => {
    const id = 'diagram-'+(charts.length+1);
    charts.push({id,source,graph,title:diagramTitles[charts.length] || id,purpose,operations});
    return '[Open rendered diagram](/Computer_Architecture/diagrams/flows/#'+id+')\n\n'+m.replace('mermaid','text');
  });
  const path='src/content/docs/'+dest;
  await mkdir(dirname(path),{recursive:true});
  await writeFile(path,'---\ntitle: '+JSON.stringify(title)+'\n---\n\n'+body);
}
const flowPath='src/content/docs/diagrams/flows.mdx';
await mkdir(dirname(flowPath),{recursive:true});
let flow='---\ntitle: Concurrency and Data Flow\n---\n\nimport Mermaid from "../../../components/Mermaid.astro";\n\nThese diagrams are generated from the current SRS and design documents.\n';
for(const chart of charts) {
  flow+='\n## '+chart.id+'\n\n**'+chart.title+'**\n\n<Mermaid source={'+JSON.stringify(chart.graph)+'} />\n';
  if (chart.purpose) flow+='\n**Purpose:** '+chart.purpose+'\n';
  if (chart.operations) flow+='\n**How it works:** '+chart.operations+'\n';
  flow+='\nSource: '+chart.source+'\n';
}
await writeFile(flowPath,flow);
