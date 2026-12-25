/* TruePitch GSAP layer — tuning-room personality: needle-swing settle,
   staff-line draw, panels rise like sheet music turning. No-op without GSAP. */
(function(){
  if(!window.gsap||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  var gsap=window.gsap;
  if(window.ScrollTrigger)gsap.registerPlugin(window.ScrollTrigger);
  gsap.from(".hero > *",{y:34,opacity:0,duration:.9,stagger:.1,ease:"power3.out"});
  gsap.from(".keys i",{scaleY:0,transformOrigin:"top",duration:.7,stagger:.018,ease:"power2.out"});
  gsap.from(".staff span",{scaleX:0,transformOrigin:"left",duration:1.1,stagger:.09,ease:"power2.inOut",delay:.25});
  gsap.fromTo("#needle",{rotation:-38,svgOrigin:"280 225"},{rotation:0,duration:1.6,ease:"elastic.out(1,.32)",delay:.4,
    onComplete:function(){gsap.set("#needle",{clearProps:"transform"});}});
  document.querySelectorAll(".stage,.panel").forEach(function(el,i){
    gsap.from(el,{y:44,opacity:0,duration:.85,ease:"power3.out",
      scrollTrigger:window.ScrollTrigger?{trigger:el,start:"top 88%"}:undefined,delay:window.ScrollTrigger?0:i*.08});
  });
})();
