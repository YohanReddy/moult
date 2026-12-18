import { Callout, CodeBlock, Heading, List, ListItem, Paragraph, Prose } from "@/components/site/prose";
import type { Block } from "../fixtures";

/** `excerpt` renders the lead of an update for the feed: blocks before the first heading, at most two. */
export function Blocks({ blocks, excerpt = false }: { blocks: Block[]; excerpt?: boolean }) {
  const firstHeading = blocks.findIndex((block) => block.type === "h2");
  const shown = excerpt ? blocks.slice(0, Math.min(2, firstHeading === -1 ? blocks.length : firstHeading)) : blocks;
  return (
    <Prose>
      {shown.map((block, index) => {
        switch (block.type) {
          case "p":
            return <Paragraph key={index}>{block.text}</Paragraph>;
          case "h2":
            return (
              <Heading key={index} id={block.id}>
                {block.text}
              </Heading>
            );
          case "ul":
            return (
              <List key={index}>
                {block.items.map((item) => (
                  <ListItem key={item}>{item}</ListItem>
                ))}
              </List>
            );
          case "callout":
            return (
              <Callout key={index} tone={block.tone}>
                {block.text}
              </Callout>
            );
          case "code":
            return <CodeBlock key={index} language={block.language} code={block.code} />;
        }
      })}
    </Prose>
  );
}
