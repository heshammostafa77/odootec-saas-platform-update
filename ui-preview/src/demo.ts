// Synthetic, local-only review data. Never used by the Kubernetes preview server.
export const demoCatalog={configured:true,user:'preview-user',administrator:true,createEnabled:true,odooReleases:[{id:'community-20',version:'20.0',edition:'Community'},{id:'enterprise-20',version:'20.0',edition:'Enterprise'},{id:'enterprise-19',version:'19.0',edition:'Enterprise'},{id:'enterprise-18',version:'18.0',edition:'Enterprise'}],projects:[
 {name:'example-enterprise',displayName:'example-enterprise',repository:'https://github.com/example/enterprise',ready:true,connect:true,host:'example-enterprise.example.invalid',revision:'0000000000000000000000000000000000000005',message:'[IMP] Example addon change 5',canShell:true,canMonitor:true,canDelete:true,canForkStaging:true,staging:[{name:'example-enterprise-stg-1',branch:'STG-example',host:'example-enterprise-stg-1.example.invalid',ready:false,building:true,odooVersion:'20.0',revision:'0000000000000000000000000000000000000008',connect:true}],odooVersion:'20.0',odooEdition:'Enterprise',branch:'PRD'},
 {name:'example-addons',displayName:'example-addons',repository:'https://github.com/example/addons',ready:false,odooVersion:'19.0',odooEdition:'Enterprise',branch:'PRD'},
 {name:'example-community',displayName:'example-community',repository:'https://github.com/example/community',ready:true,odooVersion:'20.0',odooEdition:'Community',branch:'main'},
 {name:'example-expired',displayName:'example-expired',repository:'https://github.com/example/expired',ready:false,expired:true,odooVersion:'18.0',odooEdition:'Enterprise',branch:'PRD'}]};

export const demoRepositories={baseDomain:'example.invalid',installationUrl:'https://github.com/settings/installations/123',repositories:[
 {id:'1',name:'example/new-addons',branch:'main',host:'new-addons.example.invalid',reason:''},
 {id:'2',name:'example/already-linked',branch:'main',host:'already-linked.example.invalid',reason:'Already assigned to a project'},
 {id:'3',name:'example/public-repo',branch:'main',host:'public-repo.example.invalid',reason:'Ineligible for deployment'}]};
