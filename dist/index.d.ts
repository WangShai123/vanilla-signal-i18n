import { Accessor } from "vanilla-signal";
type MessageParams = Record<string, any>;
type MessageRecord = Record<string, any>;
type LocaleMessages = Record<string, MessageRecord>;
type MissingHandler = (payload: {
  key: string;
  params: MessageParams;
  options: TranslateOptions;
  locale: string;
  i18n: I18n;
}) => string;
interface I18nOptions {
  locale?: string;
  fallbackLocale?: string;
  messages?: LocaleMessages;
  missing?: MissingHandler;
  warnMissing?: boolean;
}
interface SetMessagesOptions {
  merge?: boolean;
  [key: string]: any;
}
interface TranslateOptions {
  locale?: string;
  fallbackLocale?: string;
  [key: string]: any;
}
interface ResolveResult {
  found: boolean;
  key: string;
  locale: string;
  value: any;
}
interface I18nEvent {
  type: string;
  locale?: string;
  previousLocale?: string;
  messages?: MessageRecord | LocaleMessages;
  [key: string]: any;
}
type I18nListener = (event: I18nEvent) => void;
type Translator = (key: string, params?: MessageParams, options?: TranslateOptions) => string;
/**
 * 响应式国际化管理器。
 *
 * 在 vanilla-signal 的响应式上下文中，翻译方法会追踪查找过程中读取的语言和语言包。
 */
export declare class I18n {
  private _locale;
  private _setLocaleSignal;
  private _fallbackLocale;
  private _setFallbackSignal;
  private _messages;
  private _listeners;
  private _missing;
  private _warnMissing;
  constructor(options?: I18nOptions);
  getLocaleSignal(): Accessor<string>;
  getLocale(): string;
  setLocale(locale: string): this;
  getFallbackLocale(): string;
  setFallbackLocale(locale: string): this;
  setMessages(messages: LocaleMessages, options?: SetMessagesOptions): this;
  addMessages(locale: string, messages: MessageRecord, options?: SetMessagesOptions): this;
  getMessages(): LocaleMessages;
  getMessages(locale: string): MessageRecord;
  has(key: string, options?: TranslateOptions): boolean;
  resolve(key: string, options?: TranslateOptions): ResolveResult;
  t(key: string, params?: MessageParams, options?: TranslateOptions): string;
  createTranslator(namespace: string, defaults?: TranslateOptions): Translator;
  subscribe(listener: I18nListener): () => void;
  destroy(): void;
  private _writeMessages;
  private _notify;
  private _handleMissing;
}
export declare function createI18n(options?: I18nOptions): I18n;
export {};