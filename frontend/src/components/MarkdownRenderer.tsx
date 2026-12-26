import { useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy } from "lucide-react";

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS: any[] = [[rehypeKatex, { strict: false, throwOnError: false }], rehypeHighlight];

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (node && typeof node === "object" && "props" in (node as any)) {
    return extractText((node as any).props?.children);
  }
  return "";
}

function CodeBlockPre({ children, ...rest }: any) {
  const [copied, setCopied] = useState(false);
  const codeEl = Array.isArray(children) ? children[0] : children;
  const className = typeof codeEl?.props?.className === "string" ? codeEl.props.className : "";
  const langMatch = /language-([\w+-]+)/i.exec(className);
  const language = langMatch ? langMatch[1] : "text";
  const rawText = extractText(codeEl?.props?.children ?? children).replace(/\n$/, "");

  const handleCopy = () => {
    void navigator.clipboard.writeText(rawText).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="arona-codeblock">
      <div className="arona-codeblock__bar">
        <span className="arona-codeblock__lang">{language}</span>
        <button type="button" className="arona-codeblock__copy" onClick={handleCopy} aria-label="复制代码">
          {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          <span>{copied ? "已复制" : "复制"}</span>
        </button>
      </div>
      <pre {...rest}>{children}</pre>
    </div>
  );
}

const COMPONENTS = {
  pre: CodeBlockPre,
};

export interface MarkdownRendererProps {
  content: string;
}

export default function MarkdownRenderer({ content }: MarkdownRendererProps) {
  return (
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={COMPONENTS}>
      {content}
    </ReactMarkdown>
  );
}
