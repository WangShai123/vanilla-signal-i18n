import {
  batch,
  createSignal,
  createStore,
  untrack,
  type Accessor,
  type Setter,
} from 'vanilla-signal';

const DEFAULT_LOCALE = 'en';
const DEFAULT_FALLBACK_LOCALE = 'en';
const MESSAGE_TOKEN_RE = /\{([A-Za-z0-9_.-]+)\}/g;
// Track full-catalogue reads separately from individual language packs.
const MESSAGE_CATALOG = Symbol('messages');

type MessageParams = Record<string, any>;
type MessageRecord = Record<string, any>;
type LocaleMessages = Record<string, MessageRecord>;
type MessageStore = LocaleMessages & { [MESSAGE_CATALOG]: LocaleMessages };

interface MessageContext {
  key: string;
  locale: string;
  i18n: I18n;
}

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
type Translator = (
  key: string,
  params?: MessageParams,
  options?: TranslateOptions
) => string;

function isPlainObject(value: unknown): value is MessageRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function cloneMessages(messages: unknown = {}): MessageRecord {
  if (!isPlainObject(messages)) return {};

  const result: MessageRecord = {};
  for (const [key, value] of Object.entries(messages)) {
    if (isPlainObject(value)) {
      result[key] = cloneMessages(value);
    } else if (Array.isArray(value)) {
      result[key] = value.slice();
    } else {
      result[key] = value;
    }
  }

  return result;
}

function mergeMessages(target: unknown, source: unknown): MessageRecord {
  const result = cloneMessages(target);

  for (const [key, value] of Object.entries(
    (source || {}) as Record<string, any>
  )) {
    if (isPlainObject(value) && isPlainObject(result[key])) {
      result[key] = mergeMessages(result[key], value);
    } else {
      result[key] = isPlainObject(value) ? cloneMessages(value) : value;
    }
  }

  return result;
}

function normalizeMessages(messages: unknown = {}): LocaleMessages {
  if (!isPlainObject(messages)) return {};

  return Object.fromEntries(
    Object.entries(messages).map(([locale, localeMessages]) => [
      normalizeLocale(locale),
      cloneMessages(localeMessages),
    ])
  );
}

function normalizeLocale(locale: unknown, fallback = DEFAULT_LOCALE): string {
  if (typeof locale !== 'string') return fallback;

  const value = locale.trim().replace(/_/g, '-').toLowerCase();
  return value || fallback;
}

function getLocaleBase(locale: string): string {
  return String(locale || '').split('-')[0];
}

function* createLocaleChain(locale: string, getFallbackLocale: () => string) {
  yield locale;
  const base = getLocaleBase(locale);
  if (base && base !== locale) yield base;

  const fallback = getFallbackLocale();
  for (const lang of new Set([fallback, getLocaleBase(fallback)])) {
    if (lang && lang !== locale && lang !== base) yield lang;
  }
}

function getPathValue(source: any, path: string): any {
  if (!source || typeof path !== 'string') return undefined;
  if (Object.prototype.hasOwnProperty.call(source, path)) return source[path];

  return path.split('.').reduce((value, segment) => {
    if (value == null) return undefined;
    return value[segment];
  }, source);
}

function formatMessage(
  value: any,
  params: MessageParams,
  context: MessageContext
): string {
  const resolved =
    typeof value === 'function' ? value(params || {}, context) : value;

  if (resolved == null) return '';
  if (typeof resolved !== 'string') return String(resolved);
  if (!params || typeof params !== 'object') return resolved;

  return resolved.replace(MESSAGE_TOKEN_RE, (match, path) => {
    const param = getPathValue(params, path);
    return param == null ? match : String(param);
  });
}

function resolveBrowserLocale(fallback = DEFAULT_LOCALE): string {
  if (typeof navigator === 'undefined') return fallback;

  const languages = Array.isArray(navigator.languages)
    ? navigator.languages
    : [];
  const locale = languages[0] || navigator.language || fallback;

  return normalizeLocale(locale, fallback);
}

function resolveDocumentLocale(): string | null {
  if (typeof document === 'undefined') return null;

  const langAttr = document.documentElement?.getAttribute('lang');
  return langAttr ? normalizeLocale(langAttr) : null;
}

function resolveInitialLocale(options: I18nOptions = {}): string {
  const fallbackLocale = normalizeLocale(
    options.fallbackLocale,
    DEFAULT_FALLBACK_LOCALE
  );

  if (options.locale) {
    return normalizeLocale(options.locale, fallbackLocale);
  }

  const detected =
    resolveDocumentLocale() || resolveBrowserLocale(fallbackLocale);
  return normalizeLocale(detected, fallbackLocale);
}

/**
 * 响应式国际化管理器。
 *
 * 在 vanilla-signal 的响应式上下文中，翻译方法会追踪查找过程中读取的语言和语言包。
 */
export class I18n {
  declare private _locale: Accessor<string>;
  declare private _setLocaleSignal: Setter<string>;
  declare private _fallbackLocale: Accessor<string>;
  declare private _setFallbackSignal: Setter<string>;
  declare private _messages: MessageStore;
  declare private _listeners: Set<I18nListener>;
  declare private _missing: MissingHandler | null;
  declare private _warnMissing: boolean;

  constructor(options: I18nOptions = {}) {
    const fallbackLocale = normalizeLocale(
      options.fallbackLocale,
      DEFAULT_FALLBACK_LOCALE
    );
    const messages = normalizeMessages(options.messages);
    const initialLocale = resolveInitialLocale({
      locale: options.locale,
      fallbackLocale,
    });

    const [locale, setLocaleSignal] = createSignal(initialLocale);
    const [fallback, setFallbackSignal] = createSignal(fallbackLocale);

    this._locale = locale;
    this._setLocaleSignal = setLocaleSignal;
    this._fallbackLocale = fallback;
    this._setFallbackSignal = setFallbackSignal;
    this._messages = createStore(
      Object.assign(Object.create(null) as LocaleMessages, messages, {
        [MESSAGE_CATALOG]: messages,
      })
    );
    this._listeners = new Set();
    this._missing =
      typeof options.missing === 'function' ? options.missing : null;
    this._warnMissing = options.warnMissing === true;
  }

  getLocaleSignal(): Accessor<string> {
    return this._locale;
  }

  getLocale(): string {
    return this._locale();
  }

  setLocale(locale: string): this {
    const previousLocale = untrack(this._locale);
    const nextLocale =
      normalizeLocale(locale, '') || untrack(this._fallbackLocale);

    if (previousLocale === nextLocale) return this;

    this._setLocaleSignal(nextLocale);
    this._notify({
      type: 'locale',
      locale: nextLocale,
      previousLocale,
    });

    return this;
  }

  getFallbackLocale(): string {
    return this._fallbackLocale();
  }

  setFallbackLocale(locale: string): this {
    const previousLocale = untrack(this._fallbackLocale);
    const nextLocale = normalizeLocale(locale, DEFAULT_FALLBACK_LOCALE);

    if (previousLocale === nextLocale) return this;

    this._setFallbackSignal(nextLocale);
    this._notify({
      type: 'fallback-locale',
      locale: nextLocale,
      previousLocale,
    });

    return this;
  }

  setMessages(
    messages: LocaleMessages,
    options: SetMessagesOptions = {}
  ): this {
    const nextMessages = normalizeMessages(messages);
    const merge = Boolean(options.merge);
    if (merge) {
      for (const [locale, pack] of Object.entries(nextMessages)) {
        const current = untrack(() => this._messages[locale]);
        nextMessages[locale] = mergeMessages(current, pack);
      }
    }
    this._writeMessages(nextMessages, merge);
    this._notify({
      type: 'messages',
      messages: untrack(() => this._messages[MESSAGE_CATALOG]),
    });
    return this;
  }

  addMessages(
    locale: string,
    messages: MessageRecord,
    options: SetMessagesOptions = {}
  ): this {
    const lang = normalizeLocale(locale, '') || untrack(this._fallbackLocale);
    const nextMessages =
      options.merge === false
        ? cloneMessages(messages)
        : mergeMessages(
            untrack(() => this._messages[lang]),
            messages
          );
    this._writeMessages({ [lang]: nextMessages }, true);
    this._notify({
      type: 'messages',
      locale: lang,
      messages: untrack(() => this._messages[lang]),
    });

    return this;
  }

  getMessages(): LocaleMessages;
  getMessages(locale: string): MessageRecord;
  getMessages(locale?: string): LocaleMessages | MessageRecord {
    if (!locale) return this._messages[MESSAGE_CATALOG];

    const lang = normalizeLocale(locale, '') || this.getFallbackLocale();
    return this._messages[lang] || {};
  }

  has(key: string, options: TranslateOptions = {}): boolean {
    return this.resolve(key, options).found;
  }

  resolve(key: string, options: TranslateOptions = {}): ResolveResult {
    const locale =
      normalizeLocale(options.locale || this.getLocale(), '') ||
      this.getFallbackLocale();
    const chain = createLocaleChain(locale, () =>
      normalizeLocale(
        options.fallbackLocale || this.getFallbackLocale(),
        DEFAULT_FALLBACK_LOCALE
      )
    );

    for (const lang of chain) {
      const value = getPathValue(this._messages[lang], key);
      if (value !== undefined) {
        return {
          found: true,
          key,
          locale: lang,
          value,
        };
      }
    }

    return {
      found: false,
      key,
      locale,
      value: key,
    };
  }

  t(
    key: string,
    params: MessageParams = {},
    options: TranslateOptions = {}
  ): string {
    const result = this.resolve(key, options);

    if (!result.found) {
      return this._handleMissing(key, params, options, result);
    }

    return formatMessage(result.value, params, {
      key,
      locale: result.locale,
      i18n: this,
    });
  }

  createTranslator(
    namespace: string,
    defaults: TranslateOptions = {}
  ): Translator {
    const prefix = namespace ? `${namespace}.` : '';

    return (key, params = {}, options = {}) => {
      return this.t(`${prefix}${key}`, params, {
        ...defaults,
        ...options,
      });
    };
  }

  subscribe(listener: I18nListener): () => void {
    if (typeof listener !== 'function') {
      throw new Error('I18n.subscribe(): listener expects a function.');
    }

    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  }

  destroy(): void {
    this._listeners.clear();
    this._writeMessages({}, false);
  }

  private _writeMessages(packs: LocaleMessages, merge: boolean): void {
    const catalog = merge
      ? { ...untrack(() => this._messages[MESSAGE_CATALOG]), ...packs }
      : packs;

    batch(() => {
      if (!merge) {
        for (const lang of untrack(() => Object.keys(this._messages))) {
          if (!Object.hasOwn(packs, lang)) delete this._messages[lang];
        }
      }
      for (const [lang, pack] of Object.entries(packs)) {
        this._messages[lang] = pack;
      }
      this._messages[MESSAGE_CATALOG] = catalog;
    });
  }

  private _notify(event: I18nEvent): void {
    for (const listener of Array.from(this._listeners)) {
      listener(event);
    }
  }

  private _handleMissing(
    key: string,
    params: MessageParams,
    options: TranslateOptions,
    result: ResolveResult
  ): string {
    if (this._missing) {
      return this._missing({
        key,
        params,
        options,
        locale: result.locale,
        i18n: this,
      });
    }

    if (this._warnMissing) {
      console.warn(`I18n: missing translation for "${key}".`);
    }

    return key;
  }
}

export function createI18n(options: I18nOptions = {}): I18n {
  return new I18n(options);
}
