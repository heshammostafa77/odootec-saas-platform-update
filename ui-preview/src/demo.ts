// Synthetic, local-only review data. Never used by the Kubernetes preview server.
export const demoCatalog={configured:true,user:'preview-user',administrator:true,createEnabled:true,projects:[
 {name:'example-enterprise',displayName:'example-enterprise',repository:'https://github.com/example/enterprise',ready:true,odooVersion:'20.0',odooEdition:'Enterprise',branch:'PRD'},
 {name:'example-addons',displayName:'example-addons',repository:'https://github.com/example/addons',ready:false,odooVersion:'19.0',odooEdition:'Enterprise',branch:'PRD'},
 {name:'example-community',displayName:'example-community',repository:'https://github.com/example/community',ready:true,odooVersion:'20.0',odooEdition:'Community',branch:'main'},
 {name:'example-expired',displayName:'example-expired',repository:'https://github.com/example/expired',ready:false,expired:true,odooVersion:'18.0',odooEdition:'Enterprise',branch:'PRD'}]};
