import { AceEditorMode } from 'src/app/shared/types/scripts';
import { ConfigSchema, ServiceType } from 'src/app/shared/types/service';
import { snakeToCamelString } from 'src/app/shared/utilities/case';
import { ParsedCurl } from 'src/app/shared/utilities/curl-parser';
import { sentenceCase } from 'src/app/shared/utilities/sentence-case';
import { isRequired } from './service-fields';

/** The fields of a type as the form uses them: camelCase, one label style. */
export function configSchemaOf(type?: ServiceType): ConfigSchema[] {
  return (type?.configSchema ?? []).map(field => {
    const named = {
      ...field,
      name: snakeToCamelString(field.name),
      // "Base URL (required if not defined in Service Definition)"
      label: sentenceCase(field.label.replace(/ \(required if .*\)$/, '')),
      items:
        field.type === 'array' && Array.isArray(field.items)
          ? field.items.map((item: ConfigSchema) => ({
              ...item,
              name: snakeToCamelString(item.name),
              label: sentenceCase(item.label),
            }))
          : field.items,
    } as ConfigSchema;
    return { ...named, required: isRequired(type?.name ?? '', named) };
  });
}

/** The schema names a database's usual port only in prose: "i.e. 3306". */
export function usualPort(field: ConfigSchema): number | null {
  const port = field.description?.match(/\bi\.e\.\s*(\d{2,5})\b/)?.[1];
  return field.name === 'port' && port ? Number(port) : null;
}

/** The server accepts only what can stand in a URL. */
export function toServiceName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_-]/g, '');
}

const SCRIPT_MODES: Record<string, AceEditorMode> = {
  nodejs: AceEditorMode.NODEJS,
  python: AceEditorMode.PYTHON,
  python3: AceEditorMode.PYTHON3,
  php: AceEditorMode.PHP,
};
export const scriptModeOf = (type: string): AceEditorMode =>
  SCRIPT_MODES[type] ?? AceEditorMode.TEXT;

/** Tells an OpenAPI document from a script. */
export function isLikelyOpenApiSpec(content: string): boolean {
  return [
    /^\s*\{?\s*["']?(openapi|swagger)["']?\s*:/im,
    /["']paths["']\s*:\s*\{/i,
    /^\s*paths\s*:/im,
  ].some(pattern => pattern.test(content));
}

/** Bits of `action` in the parameters and headers of an HTTP service. */
const VERB_MASK: Record<string, number> = {
  GET: 1,
  POST: 2,
  PUT: 4,
  PATCH: 8,
  DELETE: 16,
};

/** The config values of an HTTP service that a curl command stands for. */
export function configFromCurl(
  parsed: ParsedCurl,
  options: object | null
): Record<string, unknown> {
  // 0, for a verb without a bit (HEAD, OPTIONS), applies to every verb.
  const action = VERB_MASK[parsed.method] ?? 0;
  return {
    baseUrl: parsed.baseUrl,
    parameters: parsed.parameters.map(({ name, value }) => ({
      name,
      value,
      exclude: false,
      outbound: true,
      cacheKey: false,
      action,
    })),
    headers: parsed.headers.map(({ name, value }) => ({
      name,
      value,
      passFromClient: false,
      action,
    })),
    // Merged with what the user already set.
    ...(Object.keys(parsed.options).length && {
      options: { ...(options ?? {}), ...parsed.options },
    }),
  };
}
