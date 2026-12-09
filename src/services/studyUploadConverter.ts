import { dicomLoader } from '@niivue/dicom-loader';

export const MAX_STUDY_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

export interface PreparedStudyVolume {
  id: string;
  sourceFormat: 'DICOM' | 'NIFTI';
  originalName: string;
  gzipBlob: Blob;
  sizeBytes: number;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function toNiftiGzName(name: string): string {
  const base = name.split(/[\\/]/).pop() || 'study.nii.gz';
  if (/\.nii\.gz$/i.test(base)) return base;
  if (/\.nii$/i.test(base)) return `${base}.gz`;
  return `${base.replace(/\.[^.]+$/, '')}.nii.gz`;
}

async function gzipNiftiBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<{ blob: Blob; normalizedName: string }> {
  const bytes = new Uint8Array(buffer);
  const normalizedName = toNiftiGzName(fileName);

  if (isGzipBytes(bytes)) {
    return {
      blob: new Blob([bytes], { type: 'application/gzip' }),
      normalizedName,
    };
  }

  if (typeof CompressionStream === 'undefined') {
    throw new Error(
      'This browser does not support gzip compression. Please upload a .nii.gz file.'
    );
  }

  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream('gzip'));
  const compressedBuffer = await new Response(stream).arrayBuffer();
  return {
    blob: new Blob([compressedBuffer], { type: 'application/gzip' }),
    normalizedName,
  };
}

function isNiftiFilename(name: string): boolean {
  return /\.(nii|nii\.gz)$/i.test(name);
}

function isValidNiftiMagic(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 348) return false;
  const view = new DataView(buffer);
  const sizeofLE = view.getInt32(0, true);
  const sizeofBE = view.getInt32(0, false);
  return (
    sizeofLE === 348 ||
    sizeofBE === 348 ||
    sizeofLE === 540 ||
    sizeofBE === 540
  );
}

export async function prepareStudyVolumesFromFiles(
  fileList: FileList | File[],
  onStatus?: (message: string) => void
): Promise<PreparedStudyVolume[]> {
  const files = Array.from(fileList);
  if (files.length === 0) {
    throw new Error('No imaging files selected.');
  }

  const niftiFiles = files.filter((f) => isNiftiFilename(f.name));
  const nonNiftiFiles = files.filter((f) => !isNiftiFilename(f.name));

  if (niftiFiles.length > 0) {
    if (files.length > 1 || nonNiftiFiles.length > 0) {
      throw new Error(
        'Please upload either a single .nii / .nii.gz file OR one DICOM series.'
      );
    }

    const file = niftiFiles[0];
    if (file.size > MAX_STUDY_UPLOAD_BYTES) {
      throw new Error(
        `File "${file.name}" (${formatFileSize(file.size)}) exceeds the 50 MB upload limit.`
      );
    }

    onStatus?.('Preparing NIfTI volume...');
    const rawBuffer = await file.arrayBuffer();
    const rawBytes = new Uint8Array(rawBuffer);

    if (!isGzipBytes(rawBytes) && !isValidNiftiMagic(rawBuffer)) {
      throw new Error(
        `"${file.name}" is not a valid NIfTI (.nii or .nii.gz) file.`
      );
    }

    onStatus?.(
      isGzipBytes(rawBytes)
        ? 'Validating .nii.gz file...'
        : 'Compressing .nii to .nii.gz...'
    );
    const { blob, normalizedName } = await gzipNiftiBuffer(rawBuffer, file.name);

    if (blob.size > MAX_STUDY_UPLOAD_BYTES) {
      throw new Error(
        `Compressed study "${normalizedName}" (${formatFileSize(blob.size)}) exceeds the 50 MB upload limit.`
      );
    }

    return [
      {
        id: 'nifti-0',
        sourceFormat: 'NIFTI',
        originalName: file.name,
        gzipBlob: blob,
        sizeBytes: blob.size,
      },
    ];
  }

  // Convert DICOM series to NIfTI in the browser via @niivue/dicom-loader
  onStatus?.(
    `Converting ${files.length} DICOM ${
      files.length === 1 ? 'file' : 'files'
    } to NIfTI in browser...`
  );

  const dicomInputs = await Promise.all(
    files.map(async (f) => ({
      name: f.name,
      data: await f.arrayBuffer(),
    }))
  );

  const converted = await dicomLoader(dicomInputs);
  if (!converted || converted.length === 0) {
    throw new Error(
      'No valid NIfTI volumes could be converted from the selected DICOM files.'
    );
  }

  onStatus?.(
    `Finalizing ${converted.length} converted ${
      converted.length === 1 ? 'volume' : 'volumes'
    }...`
  );

  const candidates: PreparedStudyVolume[] = [];
  for (let i = 0; i < converted.length; i++) {
    const item = converted[i];
    const { blob, normalizedName } = await gzipNiftiBuffer(item.data, item.name);
    candidates.push({
      id: `dcm-${i}-${normalizedName}`,
      sourceFormat: 'DICOM',
      originalName: normalizedName,
      gzipBlob: blob,
      sizeBytes: blob.size,
    });
  }

  if (candidates.length === 1 && candidates[0].sizeBytes > MAX_STUDY_UPLOAD_BYTES) {
    throw new Error(
      `Converted volume "${candidates[0].originalName}" (${formatFileSize(
        candidates[0].sizeBytes
      )}) exceeds the 50 MB upload limit.`
    );
  }

  return candidates;
}
