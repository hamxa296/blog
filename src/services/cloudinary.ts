import type { Block } from '../types/blockTypes';
const CLOUD_NAME = 'dfkpmldma';
const UPLOAD_PRESET = 'giki-chronicles';
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

export async function uploadImageToCloudinary(file: File): Promise<{
  success: boolean;
  imageUrl?: string;
  cloudinaryId?: string;
  error?: string;
}> {
  if (!file.type.startsWith('image/')) {
    return { success: false, error: 'Please select an image file.' };
  }
  if (file.size > MAX_FILE_SIZE) {
    return { success: false, error: 'Max file size is 10MB.' };
  }

  try {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', UPLOAD_PRESET);

    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`,
      { method: 'POST', body: formData }
    );

    if (!response.ok) {
      let detail = '';
      try {
        detail = await response.text();
      } catch {
        /* ignore */
      }
      throw new Error(`Image upload failed${detail ? `: ${detail}` : ''}`);
    }

    const data = await response.json();
    if (!data.secure_url) {
      throw new Error(
        `Upload response missing URL${data.error?.message ? `: ${data.error.message}` : ''}`
      );
    }

    return {
      success: true,
      imageUrl: data.secure_url as string,
      cloudinaryId: data.public_id as string,
    };
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Failed to upload image.';
    return { success: false, error: message };
  }
}

/**
 * Uploads images that were added to an article but only exist in this browser so far.
 * When one fails, the returned blocks keep it in place so the author can try again.
 */
export async function uploadBlockImages(
  blocks: Block[],
): Promise<{ blocks: Block[]; error?: string }> {
  let error: string | undefined;
  const uploaded = await Promise.all(
    blocks.map(async (block): Promise<Block> => {
      if (block.type !== 'image' || !block.data._file) return block;
      const res = await uploadImageToCloudinary(block.data._file);
      if (res.success && res.imageUrl) {
        return { ...block, data: { url: res.imageUrl, caption: block.data.caption } };
      }
      error = res.error || 'Failed to upload image.';
      return block;
    }),
  );
  return { blocks: uploaded, error };
}
