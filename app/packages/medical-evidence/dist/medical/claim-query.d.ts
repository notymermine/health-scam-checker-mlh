export declare const NO_BIOMEDICAL_ENTITY = "no biomedical entity identified; literature retrieval not applicable";
export declare const BACKGROUND_LITERATURE = "background literature, not direct evidence for this product";
export declare function literatureQuery(claimText: string, productName?: string): {
    query?: string;
    background: boolean;
};
