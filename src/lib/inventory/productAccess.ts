// Products and product types are managed by the investors (investor portal); merchants only view
// them and receive stock for existing products. The Hasura permission still lets merchants write
// products — the portal just doesn't offer it. Set to true to bring back the products page's
// create / edit / archive / restore UI and the matching actions (the receive-stock modal's
// "new product" lines were removed, not hidden).
export const MERCHANTS_MANAGE_PRODUCTS: boolean = false;

export const PRODUCTS_MANAGED_BY_INVESTORS_MESSAGE =
  "Products are managed by your investors";
