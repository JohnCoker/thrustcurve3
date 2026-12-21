import { HtmlValidate } from 'html-validate';

/**
 * Checks the markup that the server sends. Browsers make up for these mistakes without saying so, and not always
 * as intended: a link that is never closed can take in what comes after it.
 * Only for mistakes, not style, so that whatever this reports is worth fixing.
 */
const validator = new HtmlValidate({
  root: true,
  rules: {
    'close-order': 'error',
    'no-implicit-close': 'error',
    'no-self-closing': ['error', { ignoreForeign: true, ignoreXML: true }],
    'void-content': 'error',
    'no-dup-attr': 'error',
    'no-dup-id': 'error',
  },
});

/** Mistakes in a page, each with its line in the HTML and what is there. */
export async function markupErrors(html: string) {
  const { results } = await validator.validateString(html);
  const lines = html.split('\n');
  return results.flatMap(result => result.messages)
    .map(({ line, message }) => `line ${line}: ${message}: ${lines[line - 1]?.trim().slice(0, 120)}`);
}
