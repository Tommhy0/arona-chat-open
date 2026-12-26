import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { ChangeEvent, ClipboardEvent, DragEvent, FormEvent, KeyboardEvent } from "react";
import { FileText, FolderOpen, Paperclip, RefreshCw, Send, Square, X } from "lucide-react";
import { useStore } from "../store/useStore";
import type { ComposerAttachment } from "../store/useStore";
import { BaDialog } from "./BaDialog";

const clampProgress = (value: number): number => Math.max(0, Math.min(100, Math.round(value)));
const resolveLocalAttachmentType = (mimeType: string): ComposerAttachment["type"] => {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("audio/")) return "audio";
  if (mimeType.startsWith("video/")) return "video";
  return "file";
};

export const ChatInputArea = () => {
  const [input, setInput] = useState("");
  const [composerAttachments, setComposerAttachments] = useState<ComposerAttachment[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [libraryPickerOpen, setLibraryPickerOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  const {
    selectedPersona,
    sendingMessage,
    sendMessage,
    stopStreaming,
    uploadAttachment,
    pushToast,
    sendShortcut,
    conversationLibraryEnabled,
    libraryItems,
    libraryLoading,
    refreshLibrary,
  } = useStore(
    useShallow((state) => ({
      selectedPersona: state.selectedPersona,
      sendingMessage: state.sendingMessage,
      sendMessage: state.sendMessage,
      stopStreaming: state.stopStreaming,
      uploadAttachment: state.uploadAttachment,
      pushToast: state.pushToast,
      sendShortcut: state.profile?.send_shortcut ?? "ctrl_enter",
      conversationLibraryEnabled: state.profile?.conversation_library_enabled ?? true,
      libraryItems: state.libraryItems,
      libraryLoading: state.libraryLoading,
      refreshLibrary: state.refreshLibrary,
    })),
  );

  const hasUploadingAttachment = composerAttachments.some((item) => item.status === "uploading");
  const readyAttachments = composerAttachments.filter((item) => item.status === "ready");

  const upsertAttachment = (localId: string, patch: Partial<ComposerAttachment>) => {
    setComposerAttachments((current) =>
      current.map((item) => (item.local_id === localId ? { ...item, ...patch } : item)),
    );
  };

  const removeAttachment = (localId: string) => {
    setComposerAttachments((current) => current.filter((item) => item.local_id !== localId));
  };

  const insertLibraryAttachment = (attachment: ComposerAttachment) => {
    setComposerAttachments((current) => {
      if (current.some((item) => item.id === attachment.id && item.status !== "error")) {
        return current;
      }
      return [...current, attachment];
    });
  };

  const sendCurrentMessage = async () => {
    const text = input;
    const prevAttachments = composerAttachments;
    const attachments = readyAttachments.map(({ id, file_name, mime_type, size, url, type }) => ({
      id,
      file_name,
      mime_type,
      size,
      url,
      type,
    }));
    if ((text.trim().length === 0 && attachments.length === 0) || sendingMessage || hasUploadingAttachment) {
      return;
    }
    setInput("");
    setComposerAttachments([]);
    try {
      await sendMessage(text, attachments);
    } catch {
      // Restore unsent user draft so nothing is lost on network/API failure
      setInput((current) => (current.trim().length === 0 ? text : current));
      setComposerAttachments((current) => (current.length === 0 ? prevAttachments : current));
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (sendingMessage) {
      stopStreaming();
      return;
    }
    await sendCurrentMessage();
  };

  const openLibraryPicker = async () => {
    try {
      await refreshLibrary();
      setLibraryPickerOpen(true);
      setAttachmentMenuOpen(false);
    } catch (error) {
      pushToast(error instanceof Error ? error.message : "加载资料库失败。", "error");
    }
  };

  const insertAttachment = async (file: File) => {
    if (!file) return;
    const localId = crypto.randomUUID();
    const mimeType = file.type || "application/octet-stream";
    setComposerAttachments((current) => [
      ...current,
      {
        local_id: localId,
        id: localId,
        file_name: file.name,
        mime_type: mimeType,
        size: file.size,
        url: "",
        type: resolveLocalAttachmentType(mimeType),
        status: "uploading",
        progress: 0,
      },
    ]);
    try {
      const uploaded = await uploadAttachment(file, (percent) => upsertAttachment(localId, { progress: percent }));
      upsertAttachment(localId, { ...uploaded, status: "ready", progress: 100 });
      pushToast("附件上传成功。", "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "附件上传失败。";
      upsertAttachment(localId, { status: "error", progress: 0, error: message });
      pushToast(message, "error");
    }
  };

  const insertAttachmentList = async (files: File[]) => {
    const uploadable = files.filter((file) => file.size > 0);
    if (uploadable.length === 0) return;
    await Promise.all(uploadable.map((file) => insertAttachment(file)));
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) return;
    await insertAttachmentList(files);
    event.target.value = "";
  };

  const handleDrop = async (event: DragEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsDragOver(false);
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length === 0) return;
    await insertAttachmentList(files);
  };

  const handleDragOver = (event: DragEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLFormElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragOver(false);
    }
  };

  const handlePaste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files ?? []);
    if (files.length === 0) return;
    event.preventDefault();
    await insertAttachmentList(files);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Prevent premature submit during CJK IME composition
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      return;
    }
    const sendByCtrlEnter = sendShortcut === "ctrl_enter";
    const shouldSend = sendByCtrlEnter
      ? event.key === "Enter" && (event.ctrlKey || event.metaKey)
      : event.key === "Enter" && !event.shiftKey;
    if (shouldSend) {
      event.preventDefault();
      void sendCurrentMessage();
    }
  };

  useEffect(() => {
    if (!conversationLibraryEnabled) {
      setAttachmentMenuOpen(false);
      setLibraryPickerOpen(false);
    }
  }, [conversationLibraryEnabled]);

  useEffect(() => {
    if (!attachmentMenuOpen) return;
    const onPointer = (event: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(event.target as Node)) {
        setAttachmentMenuOpen(false);
      }
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setAttachmentMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [attachmentMenuOpen]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = "auto";
      textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
    }
  }, [input]);

  useEffect(() => {
    const handleInsertQuote = (event: Event) => {
      const customEvent = event as CustomEvent<{ text?: string; replace?: boolean }>;
      const text = customEvent.detail?.text?.trim();
      if (!text) return;
      if (customEvent.detail?.replace) {
        setInput(text);
      } else {
        setInput((current) => (current.trim().length > 0 ? `${current}\n\n${text}\n` : `${text}\n`));
      }
      textareaRef.current?.focus();
    };
    window.addEventListener("ba:insert-quote", handleInsertQuote as EventListener);
    return () => window.removeEventListener("ba:insert-quote", handleInsertQuote as EventListener);
  }, []);

  const handleInputChange = (nextVal: string) => {
    setInput(nextVal);
    if (nextVal.length > 0) {
      window.dispatchEvent(new CustomEvent("ba:composer-activity"));
    }
  };

  const placeholder =
    selectedPersona === "plana"
      ? "向普拉娜发送消息…"
      : "和阿罗娜说点什么…";

  return (
    <div className="arona-composer-shell">
      {composerAttachments.length > 0 && (
        <div className="arona-composer-attachments" aria-live="polite">
          {composerAttachments.map((attachment) => (
            <div key={attachment.local_id} className={`arona-att-chip is-${attachment.status}`}>
              {attachment.type === "image" && attachment.url ? (
                <img src={attachment.url} alt={attachment.file_name} className="arona-att-chip__thumb" />
              ) : (
                <span className="arona-att-chip__icon">
                  <FileText size={16} aria-hidden="true" />
                </span>
              )}
              <div className="arona-att-chip__meta">
                <strong title={attachment.file_name}>{attachment.file_name}</strong>
                <span>
                  {attachment.status === "uploading" &&
                    (attachment.progress >= 100 ? "处理中…" : `上传中 ${clampProgress(attachment.progress)}%`)}
                  {attachment.status === "ready" && "已就绪"}
                  {attachment.status === "error" && (attachment.error || "上传失败")}
                </span>
              </div>
              <button
                type="button"
                className="ba-button ba-button--ghost ba-button--icon ba-button--sm"
                onClick={() => removeAttachment(attachment.local_id)}
                aria-label={`移除附件 ${attachment.file_name}`}
                disabled={sendingMessage}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      <form
        className={`arona-composer${isDragOver ? " is-drag-over" : ""}`}
        onSubmit={handleSubmit}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
      >
        <div className="arona-composer__attach-wrap" ref={menuWrapRef}>
          <button
            type="button"
            className="ba-button ba-button--flat ba-button--secondary ba-button--icon"
            onClick={() => {
              if (!conversationLibraryEnabled) {
                fileRef.current?.click();
                return;
              }
              setAttachmentMenuOpen((current) => !current);
            }}
            aria-label={conversationLibraryEnabled ? "附件操作" : "上传附件"}
            aria-expanded={conversationLibraryEnabled ? attachmentMenuOpen : undefined}
            title={conversationLibraryEnabled ? "上传附件或从资料库引用" : "上传附件"}
            disabled={sendingMessage}
          >
            <Paperclip size={18} aria-hidden="true" />
          </button>

          {conversationLibraryEnabled && attachmentMenuOpen ? (
            <div className="ba-menu arona-composer-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="ba-menu__item"
                onClick={() => {
                  setAttachmentMenuOpen(false);
                  fileRef.current?.click();
                }}
                disabled={sendingMessage}
              >
                <Paperclip size={14} aria-hidden="true" />
                <span>上传本地文件</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ba-menu__item"
                onClick={() => void openLibraryPicker()}
                disabled={sendingMessage}
              >
                <FolderOpen size={14} aria-hidden="true" />
                <span>从资料库引用</span>
              </button>
            </div>
          ) : null}
        </div>

        <input ref={fileRef} type="file" className="arona-sr-only" onChange={handleFileChange} multiple />

        <textarea
          ref={textareaRef}
          className="arona-composer__input"
          placeholder={placeholder}
          aria-label="输入消息"
          rows={1}
          value={input}
          onChange={(event) => handleInputChange(event.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          disabled={sendingMessage}
        />

        {sendingMessage ? (
          <button
            type="submit"
            className="ba-button ba-button--white arona-composer__send"
            aria-label="停止接收"
            title="停止接收当前流式输出"
          >
            <Square size={15} aria-hidden="true" />
            <span className="arona-composer__send-label">停止</span>
          </button>
        ) : (
          <button
            type="submit"
            className="ba-button arona-composer__send"
            disabled={hasUploadingAttachment || (!input.trim() && readyAttachments.length === 0)}
            aria-label="发送消息"
            title="发送消息"
          >
            <Send size={16} aria-hidden="true" />
            <span className="arona-composer__send-label">发送</span>
          </button>
        )}
      </form>

      <p className="arona-composer-hint">
        {sendShortcut === "ctrl_enter"
          ? "Enter 换行 · Ctrl/⌘ + Enter 发送 · 支持拖拽或粘贴图片与文档"
          : "Enter 发送 · Shift + Enter 换行 · 支持拖拽或粘贴图片与文档"}
      </p>

      <BaDialog
        open={libraryPickerOpen}
        title="从资料库引用"
        subtitle="选择要附带在本次消息中的文件"
        closeLabel="关闭资料库选择"
        onClose={() => setLibraryPickerOpen(false)}
        headerActions={
          <button
            type="button"
            className="ba-button ba-button--flat ba-button--secondary ba-button--icon ba-button--sm"
            onClick={() => void refreshLibrary()}
            aria-label="刷新资料库"
            disabled={libraryLoading}
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>
        }
        footer={
          <>
            <span className="ba-help" style={{ margin: 0 }}>共 {libraryItems.length} 项文件</span>
            <button type="button" className="ba-button ba-button--accent" onClick={() => setLibraryPickerOpen(false)}>
              完成
            </button>
          </>
        }
      >
        {libraryItems.length === 0 ? (
          <div className="ba-content-empty">
            {libraryLoading ? "正在加载资料库…" : "资料库暂时为空，可先在「资料库」弹窗中上传常用文件。"}
          </div>
        ) : (
          <ul className="ba-content-list">
            {libraryItems.map((item) => {
              const alreadyAdded = composerAttachments.some((att) => att.id === item.id && att.status !== "error");
              return (
                <li key={item.id} className="ba-content-row">
                  <div className="ba-content-row__body">
                    <h3 title={item.file_name}>{item.file_name}</h3>
                    <p>{item.mime_type}</p>
                  </div>
                  <button
                    type="button"
                    className={`ba-button${alreadyAdded ? " ba-button--secondary" : ""}`}
                    disabled={alreadyAdded}
                    onClick={() =>
                      insertLibraryAttachment({
                        ...item,
                        local_id: crypto.randomUUID(),
                        status: "ready",
                        progress: 100,
                      })
                    }
                  >
                    {alreadyAdded ? "已添加" : "引用"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </BaDialog>
    </div>
  );
};
