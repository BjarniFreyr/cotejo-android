// The shapes Cotejo uses for the same things (`frontend/src/types.ts` there).
import { tr } from './lang';

/** What is cited, when it is not a work of the bibliography. */
export const SOURCE_KINDS: Record<string, { label: string }> = {
  work: { label: tr`Obra` },
  archive: { label: tr`Documento de arquivo` },
  letter: { label: tr`Carta ou ofício` },
  newspaper: { label: tr`Jornal` },
  'periodical piece': { label: tr`Texto de jornal ou revista` },
  report: { label: tr`Relatório` },
  law: { label: tr`Legislação` },
  parliament: { label: tr`Debates do parlamento` },
  'court case': { label: tr`Processo judicial` },
};

const GREY = '#64748b';
export const STANCES: Record<string, { label: string; color: string }> = {
  builds_on: { label: tr`Apoia-se`, color: '#338ced' },
  criticizes: { label: tr`Critica`, color: '#e76624' },
  evidence: { label: tr`Usa como fonte`, color: '#00a888' },
  comparison: { label: tr`Compara`, color: GREY },
  cites: { label: tr`Cita`, color: GREY },
};

/** The number printed on the page is the one to cite; the PDF's own count is the fallback. An EPUB may only tell chapter and paragraph. */
export const pageLabel = (p: { page_num: number; printed_page?: string }) =>
  !p.printed_page ? tr`p. ${p.page_num} do PDF` : p.printed_page.includes('§') ? p.printed_page : `p. ${p.printed_page}`;

export interface Citation {
  id: number;
  cited_work_id: number | null;
  cited_thinker_id: number | null;
  cited_author_name: string;
  cited_title: string;
  cited_year: number;
  cited_zotero_key: string;
  /** `work`, or the kind of primary source: see SOURCE_KINDS. */
  cited_kind: string;
  stance: string;
  engagement_depth: string;
  page_num: number;
  printed_page: string;
  document_id: number | null;
  /** Where the passage is; start_page is 0 when it was not found in the text. */
  start_page: number;
  start_pos: number;
  end_page: number;
  end_pos: number;
  note_id: number | null;
  confidence: 'high' | 'medium' | 'low';
  /** Empty while nobody has looked at it. */
  review: '' | 'confirmed' | 'corrected' | 'created';
  section_name: string;
  quote_passage: string;
  note_text: string;
  explanation: string;
  resolved: number;
  /** The extracted references it stands for, which is how Cotejo knows it again. Not in the first packages. */
  origins?: Origin[];
}

export interface Origin { page: number; pos: number; note: string; raw: string }

/** A page and an offset in its text: every place in a document is one of these. */
export type Place = [page: number, offset: number];

export interface OutlineEntry {
  level: number;
  title: string;
  page_num: number;
  offset: number;
}

export interface Note {
  document_id: number;
  id: number;
  number: string;
  text: string;
  start_page: number;
  start_pos: number;
  /** Its stretches of text: a note may go on in the following pages. */
  parts: [start: Place, end: Place][];
  marker_page: number;
  marker_start: number;
  marker_end: number;
}

type Box = [x0: number, y0: number, x1: number, y1: number];

/** How an EPUB wants a page to look: `pack/looks.py` says what each one is. Sizes are in `em`. */
export interface Look {
  kinds: {
    size?: number;
    align?: 'center' | 'right' | 'justify'; indent?: number; left?: number; right?: number; gap?: number; rule?: true; item?: string;
    bold?: true; italic?: true; caps?: true; case?: string; color?: string; under?: true; strike?: true; up?: 'sup' | 'sub'; mono?: true; space?: number;
  }[];
  lines: [start: number, kind: number][];
  runs: [start: number, end: number, kind: number][];
  links: [start: number, end: number, page: number, offset: number][];
  breaks: number[];
}

export interface PageContent {
  page_num: number;
  text: string;
  /** In a PDF, the place in the text and the box, in points, of each word. */
  words: [start: number, end: number, ...box: Box][];
  /** In an EPUB, how the text is formatted. */
  format: { title: string; marks: [start: number, end: number, kind: string][]; breaks: [offset: number, label: string][] } | null;
  notes: Note[];
  highlights: { id: number; kind: string; color: string; comment: string; text: string; boxes?: Box[]; start?: number; end?: number }[];
}
