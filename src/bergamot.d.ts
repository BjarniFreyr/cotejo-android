// Only what `engine.ts` uses of it.
interface Kept { delete: () => void }
interface List<T> extends Kept { push_back: (what: T) => void; get: (index: number) => T }
interface Memory extends Kept { getByteArrayView: () => Int8Array }
interface Option { qualityScores: boolean; alignment: boolean; html: boolean }
type Answers = List<Kept & { getTranslatedText: () => string }>;
export interface Bergamot {
  AlignedMemory: new (size: number, alignment: number) => Memory;
  AlignedMemoryList: new () => List<Memory>;
  VectorString: new () => List<string>;
  VectorResponseOptions: new () => List<Option>;
  TranslationModel: new (from: string, to: string, config: string, model: Memory, lex: Memory, vocab: List<Memory>, quality: null) => Kept;
  BlockingService: new (options: { cacheSize: number }) => {
    translate: (model: Kept, texts: List<string>, options: List<Option>) => Answers;
    translateViaPivoting: (first: Kept, second: Kept, texts: List<string>, options: List<Option>) => Answers;
  };
}
export function loadBergamot(module: { INITIAL_MEMORY: number; wasmBinary: ArrayBuffer; print: () => void; onAbort: () => void; onRuntimeInitialized: () => void }): Bergamot;
