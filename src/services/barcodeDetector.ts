/**
 * Lettore di codici a barre: quello del browser quando c'è, altrimenti ZXing compilato in WebAssembly
 * (iPhone, Firefox e molti computer non hanno BarcodeDetector). ZXing pesa circa 1 MB: si scarica solo
 * quando si apre la fotocamera, e dal sito di Ferro, non da un CDN esterno.
 */
export interface BarcodeReader { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> }
interface NativeDetector {
  new (opts: { formats: string[] }): BarcodeReader;
  getSupportedFormats?: () => Promise<string[]>;
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const;

/** true se si può aprire la fotocamera e c'è un modo di leggere i codici. */
export const canScanBarcodes = () => !!navigator.mediaDevices?.getUserMedia && ('BarcodeDetector' in globalThis || typeof WebAssembly === 'object');

async function nativeReader(): Promise<BarcodeReader | null> {
  const Native = (globalThis as { BarcodeDetector?: NativeDetector }).BarcodeDetector;
  if (typeof Native !== 'function') return null;
  try {
    // su alcuni sistemi la classe esiste ma non legge nessun formato
    const supported = (await Native.getSupportedFormats?.()) ?? [];
    return FORMATS.every((f) => supported.includes(f)) ? new Native({ formats: [...FORMATS] }) : null;
  } catch {
    return null;
  }
}

export async function createBarcodeReader(): Promise<BarcodeReader> {
  const native = await nativeReader();
  if (native) return native;
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url')
  ]);
  // si aspetta che il lettore sia pronto: se il download fallisce lo si dice, invece di inquadrare a vuoto
  await prepareZXingModule({ overrides: { locateFile: () => wasmUrl }, fireImmediately: true });
  return new BarcodeDetector({ formats: [...FORMATS] });
}
