// Connect one settings tablist. Abort on view teardown to detach the media query listener.
export function bindOptions(root, {signal}={}) {
  const nav=root.querySelector('.ba-options-nav')
  const tabs=[...nav.querySelectorAll(':scope > [role=tab]')]
  const pages=tabs.map(t=>root.querySelector('#'+CSS.escape(t.getAttribute('aria-controls'))))
  if(!tabs.length||pages.some(p=>!p))throw Error('Each settings tab needs a local panel')
  const mq=matchMedia('(max-width:520px)')
  function reveal(tab){
    if(!mq.matches||!tab)return
    const r=tab.getBoundingClientRect(), bounds=nav.getBoundingClientRect()
    if(r.left<bounds.left)nav.scrollLeft+=r.left-bounds.left
    else if(r.right>bounds.right)nav.scrollLeft+=r.right-bounds.right
  }
  const orient=()=>{
    nav.setAttribute('aria-orientation',mq.matches?'horizontal':'vertical')
    reveal(tabs.find(t=>t.getAttribute('aria-selected')==='true'))
  }
  mq.addEventListener('change',orient,{signal})
  orient()
  function select(index,focus=false){
    tabs.forEach((tab,i)=>{
      tab.tabIndex=i===index?0:-1
      tab.setAttribute('aria-selected',String(i===index))
      pages[i].hidden=i!==index
    })
    if(focus)tabs[index].focus({preventScroll:true})
    reveal(tabs[index])
  }
  select(Math.max(0,tabs.findIndex(t=>t.getAttribute('aria-selected')==='true')))
  tabs.forEach((tab,i)=>{
    tab.addEventListener('click',()=>select(i),{signal})
    tab.addEventListener('keydown',e=>{
      const count=tabs.length
      const keys=mq.matches?['ArrowLeft','ArrowRight']:['ArrowUp','ArrowDown']
      const dest={Home:0,End:count-1,[keys[0]]:(i+count-1)%count,[keys[1]]:(i+1)%count}[e.key]
      if(dest===undefined||e.altKey||e.metaKey||e.ctrlKey)return
      e.preventDefault()
      select(dest,true)
    },{signal})
  })
}
