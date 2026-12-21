// Site parsers are trusted, local ES modules. Return articles or links to fetch.
export default function github({ $, url, limit }) {
  if (new URL(url).pathname.startsWith('/trending')) {
    return $('article.Box-row')
      .slice(0, limit)
      .map((_, row) => ({
        title: $(row).find('h2 a').text().replace(/\s/g, ''),
        url: $(row).find('h2 a').attr('href'),
        excerpt: $(row).find('p').text().trim(),
      }))
      .get()
  }
  return [
    {
      title: $('title').text(),
      url,
      body: $('#readme, article.markdown-body, .markdown-body').first().text().trim(),
    },
  ]
}
