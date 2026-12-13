import { PaginationLinks } from '@models/pagination.model';
import {User} from "@models/auth.model";

export interface OrderProduct {
    '@context'?: string;
    '@id': string;
    '@type': string;
    id: number;
    name: string;
    partNo: string;
    weight: string;
    price: number;
    qtyStep?: number | null;
}

export interface OrderItem {
    '@context'?: string;
    '@id': string;
    '@type': string;
    id: number;
    orderRef?: string;
    product: OrderProduct;
    /** Agent orders: the managed client this line was placed for */
    onBehalfOfClient?: { id: number; name: string; code?: string | null } | null;
    quantity: number;
    unitPrice: number;
    subtotal: number;
    createdAt: string;
    updatedAt: string;
    isCustomPrice?: boolean;
}

export interface OrderLog {
    '@context'?: string;
    '@id': string;
    '@type': string;
    id: number;
    previousStatus: string;
    newStatus: string;
    comment: string;
    createdAt: string;
}

/** Kinds of documents Starlinger's ERP (abas) attaches to an order. */
export type OrderDocumentType = 'order_confirmation';

/** A downloadable order document, as listed in `Order.documents` (oldest first). */
export interface OrderDocument {
    id: number;
    type: OrderDocumentType;
    /** ISO 8601: when the document arrived from the ERP. */
    createdAt: string;
    /** API path serving the PDF (`/api/v1/orders/{id}/documents/{documentId}`). */
    url: string;
}

/** API order statuses (snake_case as served). `paid` = payment received, no longer an open payment. */
export type OrderStatus =
    | 'draft' | 'new' | 'in_process' | 'waiting_for_payment' | 'paid'
    | 'ready_for_shipment' | 'shipped' | 'delivered' | 'canceled' | 'reversal';

export interface Order {
    '@context'?: string;
    '@id': string;
    '@type': string;
    id: number;
    orderNumber: string;
    /** One of OrderStatus (kept as string: the API may add statuses before the client does). */
    status: string;
    /** Read-only: when the order was marked paid (status `paid`). */
    paidAt?: string | null;
    totalAmount: number;
    notes?: string;
    /** Customer's own reference (PO number etc.), entered at checkout. */
    customerReference?: string | null;
    /** Reference of the order in Starlinger's ERP (read-only). */
    erpReference?: string | null;
    erpSentAt?: string | null;
    /** Agent batch checkout: shared reference of all orders placed in one checkout (CHK-...). */
    checkoutReference?: string | null;
    currency?: string;
    currencyRate?: number;
    shippingAddress: string;
    billingAddress: string;
    createdAt: string;
    updatedAt: string;
    isDraft?: boolean;
    lastSavedAt: string;
    /** Full line items: present on DETAIL and write responses only, NOT on list responses. */
    items?: OrderItem[];
    /** Number of line items: present on LIST responses. */
    itemsCount?: number;
    /** Sum of item quantities: present on LIST responses. */
    totalQuantity?: number;
    /** Agent orders: distinct names of the managed clients the order was placed for. */
    onBehalfOfClientNames?: string[];
    /** Agent orders: the customer the whole order was placed for (lines may name their own). */
    onBehalfOfClient?: { id: number; name: string; code?: string | null } | null;
    user: User;
    logs?: OrderLog[];
    // Tracking fields (for dispatched status)
    trackingNumber?: string;
    trackingCarrier?: string;
    trackingUrl?: string;
    dispatchedAt?: string;
    dispatchedBy?: User;
    // Cancellation fields (for canceled status)
    cancellationReason?: string;
    cancelledAt?: string;
    cancelledBy?: User;
    // Tax fields
    totalTax?: number;
    /** Delivery cost, once known (e.g. from the ERP); null while not set. */
    deliveryCost?: number | null;
    /** Documents from the ERP (order confirmations); empty when none. */
    documents?: OrderDocument[];
    // Archive flag
    isArchived?: boolean;
}

/** One client group of a checkout (POST /api/v1/orders/checkout): one order. */
export interface CheckoutGroupPayload {
    /** Managed client IRI, or null for the own company. */
    onBehalfOfClient: string | null;
    shippingAddressId: number | null;
    billingAddressId: number | null;
    items: { product: string; quantity: number }[];
    /**
     * The total the checkout showed for this order: net lines (each rounded to cents)
     * plus the net delivery charge. The API refuses the order (409) when it costs
     * anything else now. Not sent for drafts.
     */
    expectedTotal?: number;
}

/** Checkout request: one order is created per group, atomically. */
export interface CheckoutPayload {
    isDraft: boolean;
    customerReference: string | null;
    notes: string | null;
    paymentType: string | null;
    deliveryType: string | null;
    /** The cart being placed (CartService.cartKey): the API places one cart once. */
    cartKey?: string | null;
    groups: CheckoutGroupPayload[];
}

/** 409 from the checkout: what a changed order costs now (one entry per changed group). */
export interface CheckoutChangedGroup {
    /** Position of the group in the request. */
    index: number;
    expectedTotal: number;
    itemsTotal: number;
    /** Net delivery charge the order would be placed with; null without a shipping country. */
    deliveryCost: number | null;
    total: number;
    items: { productId: number; partNo: string | null; quantity: number; unitPrice: number; subtotal: number }[];
}

/** 422 from the checkout or an order: products that can no longer be ordered. */
export interface UnavailableProduct {
    productId: number;
    partNo: string | null;
    name: string | null;
}

export interface CheckoutResponse {
    checkoutReference: string;
    orders: Order[];
}

export interface OrdersResponse {
    '@context': string;
    '@id': string;
    '@type': string;
    totalItems: number;
    member: Order[];
    view?: {
        '@id': string;
        '@type': string;
        'first'?: string;
        'last'?: string;
        'next'?: string;
        'previous'?: string;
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

export interface TransformedOrdersResponse {
    orders: Order[];
    totalOrders: number;
    pagination: PaginationLinks;
    currentPage: number;
    totalPages: number;
}
