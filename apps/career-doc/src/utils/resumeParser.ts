import type { ParsedResumePayload } from '../types/profile';
import type { WorkExperienceItem } from '../types/career';
import { toSafeHttpUrl } from './urlSafety';

const KNOWN_SKILLS: Array<{ name: string; category: 'technical' | 'software' | 'professional' | 'industry' }> = [
  { name: 'AutoCAD', category: 'software' },
  { name: 'Civil 3D', category: 'software' },
  { name: 'Revit', category: 'software' },
  { name: 'Navisworks', category: 'software' },
  { name: 'MicroStation', category: 'software' },
  { name: 'Blender', category: 'software' },
  { name: 'Unreal Engine', category: 'software' },
  { name: 'SketchUp', category: 'software' },
  { name: 'Rhino', category: 'software' },
  { name: 'SolidWorks', category: 'software' },
  { name: 'ArcGIS', category: 'software' },
  { name: 'QGIS', category: 'software' },
  { name: 'Bluebeam Revu', category: 'software' },
  { name: 'Adobe Illustrator', category: 'software' },
  { name: 'Adobe Photoshop', category: 'software' },
  { name: 'Figma', category: 'software' },
  { name: 'Three.js', category: 'technical' },
  { name: 'WebGL', category: 'technical' },
  { name: 'JavaScript', category: 'technical' },
  { name: 'TypeScript', category: 'technical' },
  { name: 'React', category: 'technical' },
  { name: 'Node.js', category: 'technical' },
  { name: 'Python', category: 'technical' },
  { name: 'SQL', category: 'technical' },
  { name: 'SQLite', category: 'technical' },
  { name: 'Tailwind CSS', category: 'technical' },
  { name: 'Git', category: 'technical' },
  { name: 'Dynamo', category: 'technical' },
  { name: 'BIM Coordination', category: 'industry' },
  { name: 'OSP Fiber Drafting', category: 'industry' },
  { name: 'Underground Utilities', category: 'industry' },
  { name: 'Municipal Permitting', category: 'industry' },
  { name: 'Construction Documentation', category: 'industry' },
  { name: 'Sheet Set Management', category: 'industry' },
  { name: 'Redline Revisions', category: 'industry' },
  { name: 'Pre-Press Production', category: 'industry' },
  { name: 'Quality Assurance', category: 'professional' },
  { name: 'Technical Documentation', category: 'professional' },
  { name: 'Cross-Functional Collaboration', category: 'professional' },
];

async function inflateRawBytes(compressed: Uint8Array, format: 'deflate-raw' | 'deflate'): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser decompression stream is unavailable.');
  }
  const stream = new DecompressionStream(format);
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  void writer.write(copy);
  void writer.close();

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
    if (total > 8 * 1024 * 1024) {
      throw new Error('Extracted resume text exceeds safe size limit.');
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function extractTextFromDocx(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder('utf-8', { fatal: false });

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const searchStart = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= searchStart; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid DOCX archive header.');
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  let cursor = view.getUint32(eocdOffset + 16, true);
  let xmlContent = '';

  for (let i = 0; i < entryCount && cursor + 46 <= bytes.length; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const compressionMethod = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));

    cursor += 46 + nameLen + extraLen + commentLen;

    if (name === 'word/document.xml') {
      if (localHeaderOffset + 30 > bytes.length) break;
      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);
      if (compressionMethod === 0) {
        xmlContent = decoder.decode(rawSlice);
      } else if (compressionMethod === 8) {
        const inflated = await inflateRawBytes(rawSlice, 'deflate-raw');
        xmlContent = decoder.decode(inflated);
      }
      break;
    }
  }

  if (!xmlContent) {
    throw new Error('Could not locate readable body text inside DOCX file.');
  }

  const doc = new DOMParser().parseFromString(xmlContent, 'application/xml');
  const paragraphs = Array.from(doc.getElementsByTagName('*')).filter(
    (el) => el.localName === 'p'
  );
  const lines = paragraphs
    .map((p) =>
      Array.from(p.getElementsByTagName('*'))
        .filter((el) => el.localName === 't' || el.localName === 'tab' || el.localName === 'br')
        .map((el) => (el.localName === 'tab' ? ' ' : el.localName === 'br' ? '\n' : el.textContent || ''))
        .join('')
        .trim()
    )
    .filter(Boolean);

  return lines.join('\n');
}

function unescapePdfLiteral(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, ' ')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_, oct: string) => String.fromCharCode(parseInt(oct, 8)));
}

function collectPdfOperators(source: string): string[] {
  const lines: string[] = [];
  const tjArrayMatches = source.matchAll(/\[([^\]]{1,4000})\]\s*TJ/g);
  for (const m of tjArrayMatches) {
    const inner = m[1];
    const parts: string[] = [];
    const litMatches = inner.matchAll(/\((?:\\.|[^\\()])*\)/g);
    for (const lm of litMatches) {
      parts.push(unescapePdfLiteral(lm[0].slice(1, -1)));
    }
    const joined = parts.join('').replace(/\s+/g, ' ').trim();
    if (joined.length >= 2) lines.push(joined);
  }
  const tjMatches = source.matchAll(/\((?:\\.|[^\\()])*\)\s*Tj/g);
  for (const m of tjMatches) {
    const text = unescapePdfLiteral(m[0].slice(1, m[0].lastIndexOf(')'))).replace(/\s+/g, ' ').trim();
    if (text.length >= 2) lines.push(text);
  }
  return lines;
}

async function extractTextFromPdf(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const latin1 = new TextDecoder('latin1').decode(bytes);
  const segments: string[] = [];

  const streamRegex = /stream\r?\n/g;
  let match: RegExpExecArray | null;
  let processed = 0;

  while ((match = streamRegex.exec(latin1)) !== null && processed < 60) {
    processed++;
    const start = match.index + match[0].length;
    const end = latin1.indexOf('endstream', start);
    if (end === -1 || end - start > 2 * 1024 * 1024) continue;

    const headerSlice = latin1.slice(Math.max(0, match.index - 240), match.index);
    const streamBytes = bytes.subarray(start, end);
    let textChunk = '';
    if (/\/FlateDecode\b/.test(headerSlice)) {
      try {
        const inflated = await inflateRawBytes(streamBytes, 'deflate');
        textChunk = new TextDecoder('latin1').decode(inflated);
      } catch {
        continue;
      }
    } else {
      textChunk = latin1.slice(start, end);
    }

    if (textChunk.includes('Tj') || textChunk.includes('TJ')) {
      segments.push(...collectPdfOperators(textChunk));
    }
  }

  if (segments.length === 0) {
    segments.push(...collectPdfOperators(latin1));
  }

  return segments.join('\n').trim();
}

function normalizeUrlField(raw?: string): string | undefined {
  if (!raw) return undefined;
  const candidate = raw.trim().replace(/[.,;)]+$/, '');
  const withScheme = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
  const safe = toSafeHttpUrl(withScheme);
  return safe || undefined;
}

export function parseResumePlainText(
  rawText: string,
  parserMode: ParsedResumePayload['parserMode'],
  fileName?: string
): ParsedResumePayload {
  const cleaned = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .trim();

  const lines = cleaned
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const unclear: string[] = [];

  // Contact extraction
  const email = cleaned.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
  const phone = cleaned.match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/)?.[0];
  const linkedinMatch = cleaned.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[a-zA-Z0-9_-]+/i)?.[0];
  const githubMatch = cleaned.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[a-zA-Z0-9_-]+/i)?.[0];
  const locationMatch = lines
    .slice(0, 8)
    .map((l) => l.match(/\b([A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)?,\s*[A-Z]{2})(?:\s+\d{5})?\b/)?.[1])
    .find(Boolean);

  // Name & headline heuristic from first lines
  const headerLines = lines.slice(0, 6).filter(
    (l) => !l.includes('@') && !/\d{3}[\s.-]\d{4}/.test(l) && !/^https?:\/\//i.test(l)
  );
  const fullName =
    headerLines.find((l) => /^[A-Za-z][A-Za-z.'-]{1,24}(?:\s+[A-Za-z.'-]{1,24}){1,3}$/.test(l)) ||
    undefined;
  const titleLine = headerLines.find(
    (l) => l !== fullName && l.length >= 10 && l.length <= 120 && !/^(summary|experience|skills|education)$/i.test(l)
  );

  // Split sections
  const sectionPattern =
    /^(?:professional\s+summary|executive\s+summary|summary|profile|about|objective|work\s+experience|professional\s+experience|experience|employment\s+history|skills|technical\s+skills|core\s+competencies|software|education|projects|selected\s+projects|certifications)$/i;

  const sections: Record<string, string[]> = { header: [] };
  let activeKey = 'header';
  for (const line of lines) {
    const normalizedHeading = line.replace(/[:\-–—|]+$/g, '').trim();
    if (sectionPattern.test(normalizedHeading)) {
      const lower = normalizedHeading.toLowerCase();
      if (lower.includes('summary') || lower === 'profile' || lower === 'about' || lower === 'objective') {
        activeKey = 'summary';
      } else if (lower.includes('experience') || lower.includes('employment')) {
        activeKey = 'experience';
      } else if (lower.includes('skill') || lower.includes('competenc') || lower === 'software') {
        activeKey = 'skills';
      } else if (lower.includes('education')) {
        activeKey = 'education';
      } else if (lower.includes('project')) {
        activeKey = 'projects';
      } else {
        activeKey = lower;
      }
      if (!sections[activeKey]) sections[activeKey] = [];
      continue;
    }
    sections[activeKey].push(line);
  }

  const summaryText = (sections.summary || []).join(' ').trim() || undefined;

  // Work Experience heuristic
  const workExperience: WorkExperienceItem[] = [];
  const expLines = sections.experience || [];
  const dateRangeRegex =
    /((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\b(?:19|20)\d{2})\s*(?:[-–—to]+)\s*((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\b(?:19|20)\d{2}|Present|Current)/i;

  let currentRole: WorkExperienceItem | null = null;
  for (const line of expLines) {
    const isBullet = /^[•\-*▪‣]\s+/.test(line);
    const dateMatch = line.match(dateRangeRegex);
    const pipeOrDashParts = line
      .replace(dateRangeRegex, '')
      .split(/\s*[|—–]\s*|\s+-\s+|\s+@\s+/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (!isBullet && (dateMatch || (pipeOrDashParts.length >= 2 && line.length <= 105))) {
      if (currentRole) workExperience.push(currentRole);
      const position = pipeOrDashParts[0] || line.replace(dateRangeRegex, '').trim() || 'Technical Role';
      const company = pipeOrDashParts[1] || 'Employer';
      const startDate = dateMatch?.[1]?.trim() || '';
      const endDateRaw = dateMatch?.[2]?.trim() || '';
      const isCurrent = /present|current/i.test(endDateRaw);
      currentRole = {
        id: `role-import-${Date.now()}-${workExperience.length}`,
        company,
        position,
        location: locationMatch || 'Columbus, OH',
        employmentType: 'Full-time',
        startDate,
        endDate: isCurrent ? 'Present' : endDateRaw,
        isCurrent,
        responsibilities: [],
        achievements: [],
        technologies: [],
      };
    } else if (currentRole) {
      const text = line.replace(/^[•\-*▪‣]\s+/, '').trim();
      if (text.length > 8) {
        currentRole.responsibilities.push(text);
      }
    }
  }
  if (currentRole) workExperience.push(currentRole);

  // Skills extraction (catalog scan + explicit Skills section tokens)
  const skills = {
    technical: [] as string[],
    software: [] as string[],
    professional: [] as string[],
    industry: [] as string[],
  };
  const seenSkills = new Set<string>();
  const lowerAll = cleaned.toLowerCase();

  for (const entry of KNOWN_SKILLS) {
    const escaped = entry.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:^|[^a-z0-9+#])${escaped}(?:$|[^a-z0-9+#])`, 'i');
    if (regex.test(lowerAll) && !seenSkills.has(entry.name.toLowerCase())) {
      skills[entry.category].push(entry.name);
      seenSkills.add(entry.name.toLowerCase());
    }
  }

  for (const sLine of sections.skills || []) {
    const stripped = sLine.replace(/^[A-Za-z &/]+:\s*/, '');
    stripped
      .split(/[,|•·;]+/)
      .map((tok) => tok.trim())
      .filter((tok) => tok.length >= 2 && tok.length <= 34 && !/^\d+$/.test(tok))
      .forEach((tok) => {
        if (!seenSkills.has(tok.toLowerCase())) {
          skills.technical.push(tok);
          seenSkills.add(tok.toLowerCase());
        }
      });
  }

  // Education extraction
  const education = (sections.education || [])
    .filter((l) => l.length > 6)
    .slice(0, 4)
    .map((line, idx) => {
      const grad = line.match(/\b(19|20)\d{2}\b/)?.[0] || '';
      const parts = line.split(/\s*[|—–-]\s*/).map((p) => p.trim()).filter(Boolean);
      return {
        id: `edu-import-${Date.now()}-${idx}`,
        degree: parts[0] || line,
        institution: parts[1] || 'Institution',
        fieldOfStudy: parts[2] || '',
        startDate: '',
        graduationDate: grad,
        details: '',
      };
    });

  // Projects extraction
  const projects = (sections.projects || [])
    .filter((l) => l.length > 10 && !/^[•\-*]/.test(l))
    .slice(0, 4)
    .map((line, idx) => {
      const parts = line.split(/\s*[:—–|]\s*/).map((p) => p.trim()).filter(Boolean);
      return {
        id: `proj-import-${Date.now()}-${idx}`,
        name: parts[0] || `Project ${idx + 1}`,
        role: titleLine || 'Contributor',
        url: '',
        startDate: '',
        endDate: '',
        description: parts.slice(1).join(' — ') || line,
        technologies: [],
      };
    });

  if (workExperience.length === 0) {
    unclear.push('No date-delimited work experience headings were detected automatically. Review or paste formatted role lines if needed.');
  }
  const totalSkills =
    skills.technical.length +
    skills.software.length +
    skills.professional.length +
    skills.industry.length;
  if (totalSkills === 0) {
    unclear.push('No technical or software skill keywords were recognized in the extracted text.');
  }

  return {
    fileName,
    parserMode,
    personal: {
      ...(fullName ? { fullName } : {}),
      ...(titleLine ? { title: titleLine } : {}),
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      ...(locationMatch ? { location: locationMatch } : {}),
      ...(normalizeUrlField(linkedinMatch) ? { linkedin: normalizeUrlField(linkedinMatch) } : {}),
      ...(normalizeUrlField(githubMatch) ? { website: normalizeUrlField(githubMatch) } : {}),
    },
    summary: {
      ...(titleLine ? { headline: titleLine } : {}),
      ...(summaryText ? { summary: summaryText } : {}),
    },
    workExperience,
    education,
    skills,
    projects,
    unclear,
  };
}

export async function parseResumeFile(
  file: File,
  aiEnabled = false
): Promise<ParsedResumePayload> {
  const lower = file.name.toLowerCase();
  const isPdf = lower.endsWith('.pdf');
  const isDocx = lower.endsWith('.docx');
  const isText = lower.endsWith('.txt') || lower.endsWith('.md');

  if (!isPdf && !isDocx && !isText) {
    throw new Error('Choose a .pdf, .docx, .txt, or .md resume file.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Resume file exceeds the 15 MB limit.');
  }

  // Try optional backend parser route first when available
  if (isPdf || isDocx) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 12000);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('aiEnabled', String(aiEnabled));
      const res = await fetch('/api/profile/import-resume', {
        method: 'POST',
        body: formData,
        signal: controller.signal,
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as ParsedResumePayload;
        return { ...data, fileName: file.name, parserMode: 'api' };
      }
    } catch {
      // Fall through cleanly to local browser parser in standalone mode
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  let text = '';
  let mode: ParsedResumePayload['parserMode'] = 'client-text';

  if (isText) {
    text = await file.text();
    mode = 'client-text';
  } else if (isDocx) {
    text = await extractTextFromDocx(await file.arrayBuffer());
    mode = 'client-docx';
  } else {
    text = await extractTextFromPdf(await file.arrayBuffer());
    mode = 'client-pdf';
  }

  if (!text || text.trim().length < 20) {
    throw new Error(
      isPdf
        ? 'No embedded text layer could be extracted from this PDF (it may be scanned). Use "Paste Resume Text" to stage changes instead.'
        : 'The selected resume file did not contain enough readable text to parse.'
    );
  }

  return parseResumePlainText(text, mode, file.name);
}
