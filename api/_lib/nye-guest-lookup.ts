export type GuestLookup =
    | { kind: 'id'; value: string }
    | { kind: 'email'; value: string }
    | { kind: 'name'; terms: string[] };

export function parseGuestLookup(raw: unknown): GuestLookup | null {
    if (typeof raw !== 'string' || /[\u0000-\u001f\u007f]/.test(raw)) return null;
    const query = raw.trim();
    if (query.length < 2 || query.length > 254) return null;
    if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(query)) {
        return { kind: 'id', value: query.toLowerCase() };
    }
    if (query.includes('@')) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(query)
            ? { kind: 'email', value: query.toLowerCase() }
            : null;
    }
    const terms = query.split(/\s+/);
    // PostgREST also treats "*" as a LIKE wildcard, so disallow it.
    if (query.length > 100 || terms.length > 8 || query.includes('*')) return null;
    return { kind: 'name', terms };
}

type Filterable<T> = {
    eq(column: string, value: string): T;
    ilike(column: string, pattern: string): T;
};

export function applyGuestLookup<T extends Filterable<T>>(query: T, lookup: GuestLookup): T {
    if (lookup.kind === 'id') return query.eq('id', lookup.value);
    if (lookup.kind === 'email') return query.eq('email', lookup.value);
    // Literal search tokens, with AND semantics to match first/last names in any order.
    return lookup.terms.reduce((result, term) =>
        result.ilike('name', '%' + term.replace(/[\\%_]/g, '\\$&') + '%'), query);
}
