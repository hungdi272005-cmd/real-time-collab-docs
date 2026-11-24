export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
];

const objectId = '[a-f\\d]{24}';
const imageReference = new RegExp(
  `^syncdoc-image:(${objectId}):(${objectId}):(${objectId})$`,
  'i'
);

export const parseImageReference = (source) => {
  const match = typeof source === 'string' && source.match(imageReference);
  return match
    ? { workspaceId: match[1], documentId: match[2], imageId: match[3] }
    : null;
};

export const validateImageFile = (file) => {
  if (!file || !IMAGE_TYPES.includes(file.type))
    throw new Error('Chỉ hỗ trợ ảnh PNG, JPEG, GIF hoặc WebP.');
  if (!file.size) throw new Error('Tệp ảnh trống.');
  if (file.size > MAX_IMAGE_BYTES) throw new Error('Ảnh tải lên tối đa 2 MB.');
};

export const hydrateImages = async (node, loadImage) => {
  if (node.type === 'image' && parseImageReference(node.attrs?.src))
    return {
      ...node,
      attrs: { ...node.attrs, src: await loadImage(node.attrs.src) },
    };
  if (!node.content?.length) return node;
  return {
    ...node,
    content: await Promise.all(
      node.content.map((child) => hydrateImages(child, loadImage))
    ),
  };
};
