declare module '@niivue/dicom-loader' {
  export interface DicomInput {
    name: string;
    data: ArrayBuffer;
  }

  export interface ConvertedFile {
    name: string;
    data: ArrayBuffer;
  }

  export function dicomLoader(
    data: Array<File | DicomInput>
  ): Promise<ConvertedFile[]>;
}
