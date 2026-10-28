import { memo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

// Local models often emit LaTeX with \( \) / \[ \] delimiters instead of the
// $ / $$ that remark-math understands. Normalise those to $ / $$ so the maths
// renders; everything else is left untouched.
function normaliseMath(text) {
  if (!text) return '';
  return String(text)
    .replace(/\\\[/g, '$$')
    .replace(/\\\]/g, '$$')
    .replace(/\\\(/g, '$')
    .replace(/\\\)/g, '$');
}

// Safe markdown renderer for BnexusAI answers. Raw HTML is NOT enabled, so a
// reply can never inject markup into the page. Links open in a new tab.
function Markdown({ children, className = '' }) {
  return (
    <div className={`studio-md ${className}`.trim()}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false, output: 'html' }]]}
        components={{
          a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
          table: ({ node: _node2, ...props }) => (
            <div className="studio-md-tablewrap"><table {...props} /></div>
          )
        }}
      >
        {normaliseMath(children)}
      </ReactMarkdown>
    </div>
  );
}

export default memo(Markdown);
