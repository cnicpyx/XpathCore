// The preview and the outgoing request use the same structured data.
export function codeSpec({ request, language, ...data }) {
  return {
    task: 'web_scraper',
    output: 'source_code_only',
    request,
    language,
    data,
    extraction: {
      text: 'visible_text',
      xpath: 'unique_per_node',
      href: 'absolute_link_url',
      src: 'absolute_media_url',
      affixes: 'non_empty_values',
    },
  };
}
