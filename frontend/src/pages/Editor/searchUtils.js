export const findTextMatches = (doc, query) => {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return [];
  const matches = [];

  doc.descendants((block, blockPosition) => {
    if (!block.isTextblock) return;
    let text = '';
    const positions = [];
    block.descendants((child, childPosition) => {
      const absolutePosition = blockPosition + 1 + childPosition;
      if (child.isText) {
        text += child.text;
        for (let index = 0; index < child.text.length; index += 1)
          positions.push(absolutePosition + index);
      } else if (child.isInline) {
        text += '\n';
        positions.push(absolutePosition);
      }
    });

    const searchable = text.toLocaleLowerCase();
    let cursor = 0;
    while (cursor <= searchable.length - term.length) {
      const index = searchable.indexOf(term, cursor);
      if (index < 0) break;
      matches.push({
        from: positions[index],
        to: positions[index + term.length - 1] + 1,
      });
      cursor = index + term.length;
    }
  });
  return matches;
};
