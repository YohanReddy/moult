import type { Metadata } from "next";
import { DocsHeader, DocsTable, Section } from "@/components/docs/parts";

export const metadata: Metadata = {
  title: "AI",
  description: "What AI can do in Moult, what is sent to the provider, and what it can never do.",
};

export default function AiDocs() {
  return (
    <>
      <DocsHeader title="AI">AI helps with writing. It suggests, and a person decides. It is part of Pro, and off until an admin turns it on in Settings.</DocsHeader>

      <Section id="features" title="What it can do">
        <DocsTable
          caption="AI features and what each one sends"
          head={["In the editor", "What is sent to the AI provider"]}
          rows={[
            ["Draft from notes", "The notes you paste, your voice guide, and up to three recent published updates as examples of tone."],
            ["Rewrite in our voice, or rewrite a GitHub draft for customers", "The update, your voice guide, and up to three recent published updates."],
            ["Suggest a title and summary", "The update and your voice guide."],
            ["Suggest a category and tags", "The update and the names of your categories and tags. It chooses only from those."],
            ["Edit selection", "The paragraphs you selected and your voice guide. In the visual editor only."],
            ["Translate", "The update."],
            ["Links to similar updates, shown on drafts", "The draft after each save, and once each of your other updates, to compare what they are about. This runs by itself while AI is on."],
            ["Write a digest, from the list of updates", "The updates you selected, their public addresses, and your voice guide."],
          ]}
        />
      </Section>

      <Section id="review" title="You review everything">
        <p>
          A suggestion opens beside what you have now, with the differences marked. Nothing changes until you choose to use it, and you can take only some of it. The text it replaces is kept in History, where text written by AI is labeled.
        </p>
        <p>AI cannot publish, schedule or send anything. Readers see a suggestion only after a person publishes it.</p>
      </Section>

      <Section id="safety" title="Text from outside">
        <p>
          Pull requests and imported text can contain instructions meant for an AI. Moult marks such text as material and gives the AI no tools. It also checks the answer: code and unknown components are removed, and so is any link or image whose address was not in the text you started from.
        </p>
      </Section>

      <Section id="data" title="Your data">
        <p>
          Requests go only to providers that do not train on them. Moult keeps a record of each request: who made it, when, which model, which update and how much text it was. The record does not hold the text itself.
        </p>
        <p>A workspace can ask for 60 suggestions an hour.</p>
      </Section>
    </>
  );
}
