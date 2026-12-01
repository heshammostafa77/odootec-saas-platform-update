import type {DevelopmentOptions} from './settings-data.ts';

// Odoo.sh-style Development build options, shared by Project Settings (the defaults) and a Development branch's
// Settings tab (its own copy). English only; radio groups so every choice and its effect is visible.
export function DevelopmentOptionsFields({value,onChange,disabled}:{value:DevelopmentOptions;onChange:(next:DevelopmentOptions)=>void;disabled:boolean}){
 const set=(patch:Partial<DevelopmentOptions>)=>onChange({...value,...patch});
 const testsOff=value.modulePolicy==='standard';
 return <div className="development-options">
  <fieldset><legend>Behavior upon new commits</legend><p className="settings-hint">Choose what happens when a new commit is pushed to the branch.</p>
   <label className="settings-radio"><input type="radio" name="onCommit" checked={value.onCommit==='build'} disabled={disabled} onChange={()=>set({onCommit:'build'})}/> Start a new build</label>
   <label className="settings-radio"><input type="radio" name="onCommit" checked={value.onCommit==='update'} disabled={disabled} onChange={()=>set({onCommit:'update'})}/> Update the existing build (keeps its database; changed modules are upgraded)</label>
   <label className="settings-radio"><input type="radio" name="onCommit" checked={value.onCommit==='none'} disabled={disabled} onChange={()=>set({onCommit:'none'})}/> Do nothing (Rebuild still builds by hand)</label>
  </fieldset>
  <fieldset><legend>Module installation</legend><p className="settings-hint">Select the module group to install automatically for each new build.</p>
   <label className="settings-radio"><input type="radio" name="modulePolicy" checked={value.modulePolicy==='all'} disabled={disabled} onChange={()=>set({modulePolicy:'all'})}/> All modules from the repository</label>
   <label className="settings-radio"><input type="radio" name="modulePolicy" checked={value.modulePolicy==='standard'} disabled={disabled} onChange={()=>set({modulePolicy:'standard'})}/> All standard Odoo and repository modules (disables the test suite)</label>
   <label className="settings-radio"><input type="radio" name="modulePolicy" checked={value.modulePolicy==='selected'} disabled={disabled} onChange={()=>set({modulePolicy:'selected'})}/> A specific list of modules</label>
   {value.modulePolicy==='selected'&&<input aria-label="Development module technical names" placeholder="module_one, module_two" value={value.modules} disabled={disabled} onChange={e=>set({modules:e.target.value})}/>}
   <label className="settings-radio"><input type="radio" name="modulePolicy" checked={value.modulePolicy==='none'} disabled={disabled} onChange={()=>set({modulePolicy:'none'})}/> No automatic installation</label>
  </fieldset>
  <fieldset><legend>Test suite</legend><p className="settings-hint">Choose the scope of the test suite. Disabling it makes builds faster, but is not considered best practice.</p>
   <label className="settings-radio"><input type="radio" name="tests" checked={!testsOff&&value.tests==='off'||testsOff} disabled={disabled||testsOff} onChange={()=>set({tests:'off'})}/> Disable the test suite</label>
   <label className="settings-radio"><input type="radio" name="tests" checked={!testsOff&&value.tests==='modules'} disabled={disabled||testsOff} onChange={()=>set({tests:'modules'})}/> Run tests on module selection</label>
   <label className="settings-radio"><input type="radio" name="tests" checked={!testsOff&&value.tests==='tags'} disabled={disabled||testsOff} onChange={()=>set({tests:'tags'})}/> Custom test filtering</label>
   {!testsOff&&value.tests==='tags'&&<><p className="settings-hint">Comma-separated Odoo test tags. Syntax: [-][tag][/module][:class][.method]</p><input aria-label="Test tags" placeholder="/my_module,:TestSales,-slow" value={value.testTags} disabled={disabled} maxLength={1000} spellCheck={false} onChange={e=>set({testTags:e.target.value})}/></>}
  </fieldset>
 </div>;
}
