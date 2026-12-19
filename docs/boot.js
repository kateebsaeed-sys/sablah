// Runs first: if the app has not opened after a while, say so and offer another try.
(function(){
  var say=function(h){var w=document.querySelector('#main>.wait');if(w)w.innerHTML=h};
  setTimeout(function(){say('نفتح الباب…<br><small>الشبكة بطيئة، لحظات.</small>')},5000);
  setTimeout(function(){say('لم يفتح الباب بعد. الشبكة ضعيفة الآن.<br><button class="btn" id="again">جرّب مرة أخرى</button>');var b=document.getElementById('again');if(b)b.onclick=function(){location.reload()}},14000);
})();
