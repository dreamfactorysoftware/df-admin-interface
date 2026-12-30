/** The tools of an agent in plain words, the most useful ones first. */
import { WRITE_VERBS } from './mcp-catalog';
import { McpServedTool } from './mcp-effective';

const WORDS: ReadonlyArray<[verb: string, words: string]> = [
  ['get_data_model', 'Which tables there are, how they join'],
  ['get_table_data', 'Rows of one table'],
  ['aggregate_data', 'Count, sum, average by group'],
  ['get_semantics', 'What a word means in this data'],
  ['list_files', 'What is in a folder'],
  ['get_file', 'What is in a file'],
  ['create_records', 'Adds rows'],
  ['update_records', 'Changes rows'],
  ['delete_records', 'Deletes rows'],
  ['create_file', 'Writes a file'],
  ['create_folder', 'Makes a folder'],
  ['delete_file', 'Deletes a file'],
  ['call_stored_procedure', 'Runs a procedure of the database'],
  ['call_stored_function', 'Runs a function of the database'],
  ['get_tables', 'Names of the tables'],
  ['get_table_schema', 'How one table is built'],
  ['get_table_fields', 'Columns of one table'],
  ['get_table_relationships', 'How one table joins others'],
  ['get_stored_procedures', 'Which procedures there are'],
  ['get_stored_functions', 'Which functions there are'],
  ['get_database_resources', 'What the database offers'],
  ['get_api_spec', 'The API as an OpenAPI file'],
  ['get_file_properties', 'Size and date of a file'],
  ['discover_services', 'What its role may do'],
  ['request_access', 'Asks a person for more rights'],
  ['list_apis', 'Which APIs are behind this server'],
  ['all_get_tables', 'Names of the tables in every database'],
  ['all_find_table', 'Finds a table in every database'],
  ['all_get_stored_procedures', 'Procedures in every database'],
  ['all_get_stored_functions', 'Functions in every database'],
  ['all_get_resources', 'What every database offers'],
  ['list_tools', 'All tools, page by page'],
  ['search_tools', 'Finds the tool for a task'],
  ['describe_tool', 'How one tool is called'],
  ['call_tool', 'Calls a tool by its name'],
  ['fetch_more', 'The rest of a long answer'],
  ['search', 'Search, as ChatGPT asks for it'],
  ['fetch', 'Fetch, as ChatGPT asks for it'],
];
/** Not run by one press, as they do something. */
const DOES = new Set<string>([
  ...WRITE_VERBS,
  'request_access',
  'call_stored_procedure',
  'call_stored_function',
  'call_tool',
]);

export interface ToolLine {
  name: string;
  words: string;
  /** Of its description, which goes along with every question. */
  tokens: number;
  /** Changes something, so it is never run by one press. */
  does: boolean;
}

/** The place in the list of the tool behind a name such as crm_get_tables. */
function knownAt(name: string): number {
  const exact = WORDS.findIndex(([verb]) => verb === name);
  if (exact >= 0) return exact;
  let at = -1;
  WORDS.forEach(([verb], i) => {
    if (
      name.endsWith(`_${verb}`) &&
      (at < 0 || verb.length > WORDS[at][0].length)
    ) {
      at = i;
    }
  });
  return at;
}

/** The first sentence of what a tool says about itself. */
const firstSentence = (text = ''): string =>
  (/^[^\n]*?[^\s.]\.(?=\s|$)/.exec(text)?.[0] ?? text.split('\n')[0]).replace(
    /\.$/,
    ''
  );

export function toolLines(
  tools: readonly McpServedTool[],
  changes: (name: string) => boolean = () => false
): ToolLine[] {
  return tools
    .map(tool => {
      const at = knownAt(tool.name);
      return {
        rank: at < 0 ? WORDS.length : at,
        line: {
          name: tool.name,
          words: at < 0 ? firstSentence(tool.description) : WORDS[at][1],
          tokens: Math.round(JSON.stringify(tool).length / 4),
          does: at < 0 ? changes(tool.name) : DOES.has(WORDS[at][0]),
        },
      };
    })
    .sort((a, b) => a.rank - b.rank || a.line.name.localeCompare(b.line.name))
    .map(({ line }) => line);
}

/** "about 350": it is an estimate, so it is a round one. */
export const aboutTokens = (tokens: number): string => {
  const step = tokens < 100 ? 10 : 50;
  return `about ${Math.max(step, Math.round(tokens / step) * step).toLocaleString('en-US')}`;
};
