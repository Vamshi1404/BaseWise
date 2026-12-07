import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' });

const components: Components = {
  table: ({ children }) => (
    <div className="reply-table-scroll" role="region" aria-label="Reply table" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
  pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
  img: ({ alt }) => alt || null,
};

const withTakeaway: Components = {
  ...components,
  p: ({ node, children }) => {
    // Split only a plain opening paragraph, after Markdown has been parsed.
    if (node?.position?.start.offset !== 0 || typeof children !== 'string') {
      return <p>{children}</p>;
    }
    const first = sentences.segment(children)[Symbol.iterator]().next().value?.segment;
    if (!first) return <p>{children}</p>;
    const rest = children.slice(first.length).trimStart();
    return (
      <>
        <p className="answer-lead">{first.trimEnd()}</p>
        {rest && <p>{rest}</p>}
      </>
    );
  },
};

export function ReplyMarkdown({ children, takeaway = false }: { children: string; takeaway?: boolean }) {
  return (
    <Markdown remarkPlugins={[remarkGfm]} components={takeaway ? withTakeaway : components}>
      {children}
    </Markdown>
  );
}
