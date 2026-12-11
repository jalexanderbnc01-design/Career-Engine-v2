import {
  KnowledgeChecklistItem,
  KnowledgeSection,
  KnowledgeTemplate,
} from './types';

const PRIVATE_SECTION_PATTERN =
  /^(13\.\d+|02\b)|departure|termination|reputation|unverified|risk|former supervisor|employment history|orc\s*§|fishel|emh&t|weakness|personal challenge/i;

export function parseMarkdownSections(markdown: string): KnowledgeSection[] {
  const sections: KnowledgeSection[] = [];
  const lines = (markdown || '').split(/\r?\n/);
  let current: KnowledgeSection | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = /^(#{2,4})\s+(.+)$/.exec(line);
    if (match) {
      if (current) {
        current.body = current.body.trim();
        sections.push(current);
      }
      const level = match[1].length;
      const title = match[2].trim();
      const codeMatch = /^(\d{1,2}(?:\.\d{1,2})?)\s*[—–\-:]/.exec(title);
      const code = codeMatch ? codeMatch[1] : `S${sections.length + 1}`;
      current = {
        id: `sec-${sections.length}-${code.replace(/[^a-zA-Z0-9]/g, '_')}`,
        code,
        level,
        title,
        body: '',
        isPrivate: PRIVATE_SECTION_PATTERN.test(title),
      };
    } else if (current) {
      current.body += `${line}\n`;
    }
  }

  if (current) {
    current.body = current.body.trim();
    sections.push(current);
  }

  if (sections.length === 0 && markdown.trim().length > 0) {
    sections.push({
      id: 'sec-0-doc',
      code: '01',
      level: 2,
      title: 'Document overview',
      body: markdown.trim(),
      isPrivate: false,
    });
  }

  return sections;
}

export function findSectionByCode(
  sections: KnowledgeSection[],
  code: string
): KnowledgeSection | undefined {
  if (!code) return undefined;
  return (
    sections.find((s) => s.code === code) ||
    sections.find((s) => s.title.startsWith(`${code} —`) || s.title.startsWith(`${code} -`))
  );
}

export function extractChecklists(sections: KnowledgeSection[]): KnowledgeChecklistItem[] {
  const items: KnowledgeChecklistItem[] = [];
  const seen = new Set<string>();

  for (const section of sections) {
    const lines = section.body.split(/\r?\n/);
    const isChecklistSection =
      /^10\./.test(section.code) ||
      /^05$/.test(section.code) ||
      /checklist|readiness|action plan|verify|verification/i.test(section.title);

    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      const taskMatch = /^[-*]\s+\[([ xX])\]\s+(.+)$/.exec(trimmed);
      if (taskMatch) {
        const text = taskMatch[2].replace(/\*\*/g, '').trim();
        const key = `${section.code}::${text.toLowerCase()}`;
        if (text.length > 3 && !seen.has(key)) {
          seen.add(key);
          items.push({
            id: `chk-${section.code}-${items.length}`,
            sectionCode: section.code,
            sectionTitle: section.title,
            text,
            defaultChecked: taskMatch[1].toLowerCase() === 'x',
          });
        }
        continue;
      }

      if (isChecklistSection) {
        const bulletMatch = /^(?:[-*]|\d+\.)\s+(.+)$/.exec(trimmed);
        if (bulletMatch) {
          const text = bulletMatch[1].replace(/\*\*/g, '').replace(/`/g, '').trim();
          const key = `${section.code}::${text.toLowerCase()}`;
          if (text.length >= 8 && text.length <= 220 && !seen.has(key)) {
            seen.add(key);
            items.push({
              id: `chk-${section.code}-${items.length}`,
              sectionCode: section.code,
              sectionTitle: section.title,
              text,
              defaultChecked: false,
            });
          }
        }
      }
    }
  }

  return items;
}

export function extractTemplates(sections: KnowledgeSection[]): KnowledgeTemplate[] {
  const templates: KnowledgeTemplate[] = [];
  let counter = 0;

  for (const section of sections) {
    const body = section.body;
    const isTemplateArea =
      /^12\./.test(section.code) ||
      /^14\./.test(section.code) ||
      /template|script|message|email|follow-up|resignation|outreach|response|wording/i.test(
        section.title
      );

    // 1. Fenced blocks containing scripts/templates
    const fenceRe = /```(?:[a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let match: RegExpExecArray | null;
    while ((match = fenceRe.exec(body)) !== null) {
      const content = match[1].trim();
      if (content.length >= 30) {
        counter += 1;
        const target = /subject:|thank you|follow|resign|notice|dear|hi \[|hello \[/i.test(content)
          ? 'follow-up'
          : 'communication';
        templates.push({
          id: `tpl-${section.code}-${counter}`,
          sectionCode: section.code,
          sectionTitle: section.title,
          label: `${section.title} · Template ${counter}`,
          body: content,
          target,
        });
      }
    }

    // 2. Quoted or blockquote templates inside 12.x / 14.x sections
    if (isTemplateArea) {
      const quoteLines = body
        .split(/\r?\n/)
        .filter((l) => l.trim().startsWith('>'))
        .map((l) => l.replace(/^\s*>\s?/, ''));
      const quoteText = quoteLines.join('\n').trim();
      if (quoteText.length >= 35) {
        counter += 1;
        templates.push({
          id: `tpl-q-${section.code}-${counter}`,
          sectionCode: section.code,
          sectionTitle: section.title,
          label: `${section.title} · Excerpt`,
          body: quoteText,
          target: /^12\.0[345]|follow|thank|resign/i.test(section.title + ' ' + section.code)
            ? 'follow-up'
            : 'communication',
        });
      } else if (!body.includes('```') && body.length >= 80 && body.length <= 1800) {
        counter += 1;
        templates.push({
          id: `tpl-s-${section.code}-${counter}`,
          sectionCode: section.code,
          sectionTitle: section.title,
          label: section.title,
          body,
          target: /^12\.0[345]|^14\.|follow|thank|resign/i.test(section.title + ' ' + section.code)
            ? 'follow-up'
            : 'communication',
        });
      }
    }
  }

  return templates;
}

export function isSafeHttpUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
