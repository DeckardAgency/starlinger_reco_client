
// Base Client interface
export interface Client {
    '@context'?: string;
    '@id': string;
    '@type': string;
    id: number;
    name: string;
    /** abas customer number; null for a company that has none. */
    code: string | null;
    description?: string;
    address?: string;
    phoneNumber?: string;
    email?: string;
    vatNumber?: string;
    maxActiveUsers?: number | null;
    isActive: boolean;
    isArchived: boolean;
    createdAt: string;
    updatedAt: string;
}

// Extended Client interface with relations (for GET by ID)
export interface ClientDetail extends Client {
    users?: ClientUser[];
    productPrices?: ProductPrice[];
}

// User reference within Client
export interface ClientUser {
    '@context'?: string;
    '@id': string;
    '@type': string;
    id: number;
    email: string;
    firstName: string;
    lastName: string;
}

// Product price configuration for client
export interface ProductPrice {
    '@context'?: string;
    '@id': string;
    '@type': string;
    id: number;
    product: string;  // IRI reference to product
    price: number;
    discountPercentage: number;
}

// Client collection response
export interface ClientsResponse {
    '@context'?: string;
    '@id'?: string;
    '@type'?: string;
    member: Client[];
    totalItems: number;
    view?: {
        '@id': string;
        type: string;
        first?: string;
        last?: string;
        previous?: string;
        next?: string;
    };
    search?: {
        '@type': string;
        template: string;
        variableRepresentation: string;
        mapping: Array<{
            '@type': string;
            variable: string;
            property: string;
            required: boolean;
        }>;
    };
}

export interface UpdateClientDto {
    name?: string;
    code?: string;
    description?: string;
    address?: string;
    phoneNumber?: string;
    email?: string;
    vatNumber?: string;
    maxActiveUsers?: number | null;
    isActive?: boolean;
    isArchived?: boolean;
}

// Address for a client (from /api/v1/clients/{id}/addresses)
export interface ClientAddress {
    '@context'?: string;
    '@id'?: string;
    '@type'?: string;
    id: number;
    street: string;
    city: string;
    postalCode?: string;
    country?: {
        '@id'?: string;
        id: number;
        name: string;
        code: string;
        defaultTaxPercent?: string | null;
        taxType?: {
            id: number;
            name: string;
            percent: string;
        } | null;
    };
    isBilling: boolean;
    isDelivery: boolean;
    isActive: boolean;
    name?: string;
    phone?: string;
    email?: string;
}

export interface ClientAddressesResponse {
    '@context'?: string;
    '@id'?: string;
    '@type'?: string;
    member: ClientAddress[];
    totalItems: number;
}
