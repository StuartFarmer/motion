import { Fragment, type Node, type Schema } from "@tiptap/pm/model";

export function renderTableEquations(
  content: Fragment,
  schema: Schema,
  inCell = false,
): Fragment {
  if (!schema.nodes.mathInline) return content;
  const nodes: Node[] = [];
  let changed = false;
  content.forEach((node) => {
    if (
      node.isText &&
      inCell &&
      !node.marks.some((mark) => mark.type.spec.code)
    ) {
      let end = 0;
      for (const match of node.text.matchAll(/(?<!\\)\\\((.+?)\\\)/g)) {
        if (match.index > end) nodes.push(node.cut(end, match.index));
        nodes.push(
          schema.nodes.mathInline.create({ text: match[1] }, null, node.marks),
        );
        end = match.index + match[0].length;
      }
      if (end) {
        changed = true;
        if (end < node.nodeSize) nodes.push(node.cut(end));
        return;
      }
    } else if (!node.isLeaf && !node.type.spec.code) {
      const nested = renderTableEquations(
        node.content,
        schema,
        inCell ||
          node.type.name === "tableCell" ||
          node.type.name === "tableHeader",
      );
      if (nested !== node.content) {
        changed = true;
        nodes.push(node.copy(nested));
        return;
      }
    }
    nodes.push(node);
  });
  return changed ? Fragment.from(nodes) : content;
}
