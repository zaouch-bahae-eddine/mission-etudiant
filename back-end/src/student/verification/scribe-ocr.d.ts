declare module 'scribe.js-ocr' {
    interface OcrDocument {
        recognize(options: {
            langs: string[];
            ocrPages: 'all';
            usePDFText: {
                native: { main: boolean; supp: boolean };
                ocr: { main: boolean; supp: boolean };
            };
        }): Promise<unknown>;
        exportData(format: 'txt'): Promise<string>;
        close(): Promise<void>;
    }

    const scribe: {
        openDocument(
            files: { pdfFiles: ArrayBuffer[] } | { imageFiles: ArrayBuffer[] },
        ): Promise<OcrDocument>;
        terminate(): Promise<void>;
    };

    export default scribe;
}
