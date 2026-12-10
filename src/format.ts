/** Mise en forme de texte commune à tous les modules (indépendante de Discord). */

/** Remplace les variables `{nom}` d'un message ; les variables inconnues sont laissées telles quelles. */
export function fillTemplate(template: string, variables: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(variables, name) ? String(variables[name]) : match,
  );
}

/** Nombre suivi du mot accordé (chaque mot prend un « s ») : `plural(3, 'membre classé')` → « 3 membres classés ». */
export const plural = (count: number, words: string) => `${count} ${count > 1 ? words.replace(/\S+/g, '$&s') : words}`;

/** Barre de progression textuelle. */
export function progressBar(current: number, needed: number, size = 14): string {
  const filled = Math.min(size, Math.floor((current / needed) * size));
  return '▰'.repeat(filled) + '▱'.repeat(size - filled);
}
