import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown, celdas, esTabla } from '../src/dashboard/components/Markdown';

const ver = (texto: string) => renderToStaticMarkup(createElement(Markdown, { texto }));

describe('tablas en Por aprobar', () => {
  it('pinta la tabla con sus ligas, no las barras', () => {
    const html = ver('Antes:\n\n| Quién | Precio |\n| --- | ---: |\n| [Uno](https://uno.mx/) | 8,000 MXN |\n| Dos | **15,000** |\n\nDespués.');
    expect(html).toContain('<table');
    expect(html.match(/<tr/g)).toHaveLength(3);
    expect(html).toContain('href="https://uno.mx/"');
    expect(html).toContain('<strong>15,000</strong>');
    expect(html).not.toContain('|');
    expect(html).toContain('Después.');
  });

  it('una tabla pegada al párrafo no se lo come', () => {
    const html = ver('Mira la tabla:\n| A | B |\n|---|---|\n| 1 | 2 |');
    expect(html).toContain('Mira la tabla:</p>');
    expect(html).toContain('<table');
  });

  it('rellena las celdas que faltan y respeta la barra escapada', () => {
    expect(celdas('| a \\| b | c |')).toEqual(['a | b', 'c']);
    expect(ver('| A | B |\n| --- | --- |\n| solo |').match(/<td/g)).toHaveLength(2);
  });

  it('un texto con barra sin renglón de guiones sigue siendo párrafo', () => {
    expect(esTabla(['uno | dos', 'tres'], 0)).toBe(false);
    expect(ver('uno | dos')).toContain('uno | dos</p>');
  });
});
