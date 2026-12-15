# Gate A prototype copy

Draft for human language review. The copy supports five study flows and the urgent safety exercise in workstreams 1 and 11. Facilitators can show the states in sequence, ask the question in the participant's preferred language, and keep the intended answer for debrief. Use only the relevant status and action for each screen.

Trace [UX-04 and I18N-01](../requirements-traceability.md) to [Gate A](../plan.md) and the [acceptance matrix](../testing/acceptance-matrix.md). This is the prototype copy and placeholder slice of T12 and T21. Both acceptance items remain open. Native-speaker review, participant sessions and installed-app tests are pending.

## Synthetic example values

These are study examples. The two deadlines happen to show the same time and belong to separate screens. Amounts and times below are display-ready values. Minute placeholders are numbers with the unit written in each locale's copy. Braces identify named variables.

| Placeholder | Example |
| --- | --- |
| `{basePrice}` | ₹600 |
| `{baseMinutes}` | 30 |
| `{inspectionFee}` | ₹250 |
| `{inspectionMinutes}` | 30 |
| `{requestedTime}` | 10:00 |
| `{confirmationDeadline}` | 09:00 |
| `{estimatedNet}` | ₹500 |
| `{offerExpiry}` | 09:00 |
| `{extraPrice}` | ₹150 |
| `{extraMinutes}` | 15 |
| `{proposedTotal}` | ₹750 |
| `{proposedMinutes}` | 45 |

## 1. Request and confirmation · Customer

| Screen or action | English (en) | Hindi (hi) | Gujarati (gu) | Hinglish (hi-Latn) | Gujlish (gu-Latn) |
| --- | --- | --- | --- | --- | --- |
| Fixed repair | Adjust cabinet hinge · {basePrice} · {baseMinutes} min | कैबिनेट का कब्ज़ा ठीक करना · {basePrice} · {baseMinutes} मिनट | કબાટનો મિજાગરો ગોઠવવો · {basePrice} · {baseMinutes} મિનિટ | Cabinet ka hinge theek karna · {basePrice} · {baseMinutes} min | Kabat no hinge gothavvo · {basePrice} · {baseMinutes} min |
| Inspection option | Inspection visit · {inspectionFee}. If a repair is needed, you'll get a separate quote. | जाँच की विज़िट · {inspectionFee}। मरम्मत की ज़रूरत हुई तो उसका खर्च अलग से बताया जाएगा। | તપાસ માટેની મુલાકાત · {inspectionFee}. સમારકામની જરૂર પડશે તો તેનો ભાવ અલગથી જણાવાશે. | Jaanch ki visit · {inspectionFee}. Repair ki zaroorat hui to uska quote alag milega. | Check karva mate visit · {inspectionFee}. Repair ni jarur padse to eno quote alag malse. |
| Inspection details | Inspection details | जाँच की जानकारी | તપાસની વિગતો | Jaanch ki jaankari | Tapas ni vigato |
| Inspection scope | The visit takes up to {inspectionMinutes} minutes. The fee covers checking the problem and explaining the next step. Repair and materials are separate. | विज़िट में {inspectionMinutes} मिनट तक लग सकते हैं। शुल्क में समस्या की जाँच और अगला कदम समझाना शामिल है। मरम्मत और सामान अलग हैं। | મુલાકાતમાં {inspectionMinutes} મિનિટ સુધી લાગી શકે છે. ફીમાં સમસ્યાની તપાસ અને આગળનું પગલું સમજાવવાનું સામેલ છે. સમારકામ અને સામગ્રી અલગ છે. | Visit mein {inspectionMinutes} minute tak lag sakte hain. Fee mein problem ki jaanch aur agla step samjhana shamil hai. Repair aur materials alag hain. | Mulakat ma {inspectionMinutes} minute sudhi lagi shake chhe. Fee ma samasya ni tapas ane aagal nu paglu samjavvanu samel chhe. Repair ane samagri alag chhe. |
| Return from inspection | Back to carpenter services | बढ़ई की सेवाओं पर वापस जाएँ | સુથારની સેવાઓ પર પાછા જાઓ | Carpenter ki services par wapas jaayein | Suthar ni services par pachha jao |
| Send request | Request hinge repair at {requestedTime} | कैबिनेट का कब्ज़ा ठीक कराने के लिए {requestedTime} का समय माँगें | કબાટનો મિજાગરો ગોઠવવા માટે {requestedTime} નો સમય માગો | Cabinet ka hinge theek karne ke liye {requestedTime} ka slot request karein | Kabat no hinge gothavva mate {requestedTime} no slot request karo |
| Pending | Requested time · {requestedTime}. Confirmation pending. Confirmation deadline · {confirmationDeadline}. | माँगा गया समय · {requestedTime}। पुष्टि बाकी है। पुष्टि की आखिरी समय-सीमा · {confirmationDeadline}। | માગેલો સમય · {requestedTime}. પુષ્ટિ બાકી છે. પુષ્ટિની છેલ્લી સમયમર્યાદા · {confirmationDeadline}. | {requestedTime} ka slot request kiya hai. Confirmation baaki hai. Confirmation ki deadline · {confirmationDeadline}. | {requestedTime} no slot request karyo chhe. Confirmation baki chhe. Confirmation ni deadline · {confirmationDeadline}. |
| Confirmed | Booking confirmed for {requestedTime}. | {requestedTime} की बुकिंग पक्की है। | {requestedTime} ની બુકિંગ પાકી છે. | {requestedTime} ki booking pakki hai. | {requestedTime} ni booking pakki chhe. |
| No confirmation by deadline | Request closed without confirmation. | पुष्टि के बिना अनुरोध बंद हो गया। | પુષ્ટિ વગર વિનંતી બંધ થઈ ગઈ. | Confirmation ke bina request band ho gayi. | Confirmation vagar request bandh thai gai. |
| Next action | See other times | दूसरे समय देखें | બીજા સમય જુઓ | Doosre slots dekhein | Bija slots juo |

**Example renders (synthetic)**

- Adjust cabinet hinge · ₹600 · 30 min
- जाँच की विज़िट · ₹250। मरम्मत की ज़रूरत हुई तो उसका खर्च अलग से बताया जाएगा।
- માગેલો સમય · 10:00. પુષ્ટિ બાકી છે. પુષ્ટિની છેલ્લી સમયમર્યાદા · 09:00.

**Ask** “Can you count on someone coming at 10:00 from this screen? What does the ₹250 cover?”

**Intended answer** The pending request needs confirmation by 09:00. Only the confirmed screen shows a booked visit at 10:00. ₹250 covers the inspection visit, with any repair quoted separately.

## 2. Login and job offer · Partner

| Screen or action | English (en) | Hindi (hi) | Gujarati (gu) | Hinglish (hi-Latn) | Gujlish (gu-Latn) |
| --- | --- | --- | --- | --- | --- |
| Email code delayed | Still waiting for the code? Check your email and spam folder. | कोड अभी तक नहीं आया? ईमेल और स्पैम फ़ोल्डर देखें। | કોડ હજુ આવ્યો નથી? ઈમેલ અને સ્પામ ફોલ્ડર તપાસો. | Code abhi tak nahi aaya? Email aur spam folder check karein. | Code haju aavyo nathi? Email ane spam folder check karo. |
| Resend when available | Send a new code | नया कोड भेजें | નવો કોડ મોકલો | Naya code bhejein | Navo code moklo |
| Eligible offer | Adjust cabinet hinge · {baseMinutes} min. Estimated take-home pay {estimatedNet}. Offer ends at {offerExpiry}. Only the approximate area is shown before acceptance. | कैबिनेट का कब्ज़ा ठीक करना · {baseMinutes} मिनट। कटौती के बाद अनुमानित कमाई {estimatedNet}। ऑफ़र {offerExpiry} पर खत्म होगा। स्वीकार करने से पहले सिर्फ़ आसपास का इलाका दिखेगा। | કબાટનો મિજાગરો ગોઠવવો · {baseMinutes} મિનિટ. કપાત પછી અંદાજિત કમાણી {estimatedNet}. ઑફર {offerExpiry} વાગ્યે પૂરી થશે. સ્વીકારતાં પહેલાં માત્ર અંદાજિત વિસ્તાર દેખાશે. | Cabinet ka hinge theek karna · {baseMinutes} min. Katauti ke baad lagbhag {estimatedNet} milenge. Offer {offerExpiry} par khatam hoga. Accept karne se pehle sirf aas-paas ka area dikhega. | Kabat no hinge gothavvo · {baseMinutes} min. Kapaat pachhi andaje {estimatedNet} malse. Offer {offerExpiry} vage puro thase. Accept karta pahela fakt andajit area dekhase. |
| Accept action | Accept job | काम स्वीकार करें | કામ સ્વીકારો | Job accept karein | Job accept karo |
| Offer expired | Offer expired. You can no longer accept this job. | ऑफ़र खत्म हो गया। अब आप यह काम स्वीकार नहीं कर सकते। | ઑફર પૂરી થઈ ગઈ. હવે તમે આ કામ સ્વીકારી શકતા નથી. | Offer khatam ho gaya. Ab aap ye job accept nahi kar sakte. | Offer puro thai gayo. Have tame aa job accept kari shakta nathi. |
| Accepted | Job accepted. View job details for the address. | आपने काम स्वीकार कर लिया है। पते के लिए काम की जानकारी देखें। | તમે કામ સ્વીકારી લીધું છે. સરનામા માટે કામની વિગતો જુઓ. | Aapne job accept kar li hai. Address ke liye job details dekhein. | Tame job accept kari lidhi chhe. Address mate job ni details juo. |
| Job details | Job details | काम की जानकारी | કામની વિગતો | Job details | Job ni details |
| Sample address | Sample address: Demo Building, Test Lane. This is not a real visit address. | नमूना पता: डेमो बिल्डिंग, टेस्ट लेन। यह किसी असली विज़िट का पता नहीं है। | નમૂનાનું સરનામું: ડેમો બિલ્ડિંગ, ટેસ્ટ લેન. આ સાચી મુલાકાતનું સરનામું નથી. | Sample address: Demo Building, Test Lane. Yeh asli visit ka address nahi hai. | Sample address: Demo Building, Test Lane. Aa khari mulaqat nu sarnamu nathi. |
| Return from job details | Back to accepted job | स्वीकार किए गए काम पर वापस जाएँ | સ્વીકારેલા કામ પર પાછા જાઓ | Accept ki hui job par wapas jaayein | Accept kareli job par pachha jao |

**Example render (synthetic)**

- Cabinet ka hinge theek karna · 30 min. Katauti ke baad lagbhag ₹500 milenge. Offer 09:00 par khatam hoga. Accept karne se pehle sirf aas-paas ka area dikhega.

**Ask** “What would you do if the email code is late? If you open this offer after it expires, is the job yours? When can you see the address?”

**Intended answer** Check email and spam, then request another code when available. An expired offer cannot be accepted, and expiry does not indicate a voluntary decline. ₹500 is estimated take-home pay. The address is in the job details after acceptance.

## 3. Extra work and schedule conflict · Customer

| Screen or action | English (en) | Hindi (hi) | Gujarati (gu) | Hinglish (hi-Latn) | Gujlish (gu-Latn) |
| --- | --- | --- | --- | --- | --- |
| Proposed extra | Also adjust the handle · +{extraPrice} · +{extraMinutes} min. Proposed total · {proposedTotal} · {proposedMinutes} min. Waiting for your approval. | हैंडल भी ठीक करना · +{extraPrice} · +{extraMinutes} मिनट। प्रस्तावित कुल · {proposedTotal} · {proposedMinutes} मिनट। आपकी मंज़ूरी बाकी है। | હેન્ડલ પણ ગોઠવવું · +{extraPrice} · +{extraMinutes} મિનિટ. સૂચવેલ કુલ · {proposedTotal} · {proposedMinutes} મિનિટ. તમારી મંજૂરી બાકી છે. | Handle bhi theek karna · +{extraPrice} · +{extraMinutes} min. Naya proposed total · {proposedTotal} · {proposedMinutes} min. Aapki approval baaki hai. | Handle pan gothavvo · +{extraPrice} · +{extraMinutes} min. Suchavel total · {proposedTotal} · {proposedMinutes} min. Tamari manjoori baki chhe. |
| Approval action when time is available | Approve extra work · {proposedTotal} total · {proposedMinutes} min | अतिरिक्त काम मंज़ूर करें · कुल {proposedTotal} · {proposedMinutes} मिनट | વધારાનું કામ મંજૂર કરો · કુલ {proposedTotal} · {proposedMinutes} મિનિટ | Extra kaam approve karein · total {proposedTotal} · {proposedMinutes} min | Vadharanu kaam approve karo · total {proposedTotal} · {proposedMinutes} min |
| Conflict | The extra time overlaps the partner's next job. Only the cabinet hinge adjustment remains booked · {basePrice} · {baseMinutes} min. | बढ़ा हुआ समय पार्टनर के अगले काम से टकराता है। बस कैबिनेट का कब्ज़ा ठीक करने की बुकिंग है · {basePrice} · {baseMinutes} मिनट। | વધારાનો સમય પાર્ટનરના પછીના કામ સાથે અથડાય છે. ફક્ત કબાટનો મિજાગરો ગોઠવવાનું કામ બુક છે · {basePrice} · {baseMinutes} મિનિટ. | Extra time partner ki agli job se takra raha hai. Sirf cabinet ka hinge theek karna booked hai · {basePrice} · {baseMinutes} min. | Vadharano samay partner na pachhina kaam sathe athday chhe. Fakt kabat no hinge gothavvanu kaam booked chhe · {basePrice} · {baseMinutes} min. |
| Next action on conflict | Ask support about another visit | दूसरी विज़िट के लिए सहायता टीम से पूछें | બીજી મુલાકાત માટે સહાય ટીમને પૂછો | Doosri visit ke liye support se poochhein | Biji visit mate support ne puchho |

**Example render (synthetic)**

- Handle pan gothavvo · +₹150 · +15 min. Suchavel total · ₹750 · 45 min. Tamari manjoori baki chhe.
- Vadharano samay partner na pachhina kaam sathe athday chhe. Fakt kabat no hinge gothavvanu kaam booked chhe · ₹600 · 30 min.

**Ask** “What would you get for ₹750? When the extra time conflicts, what work is still booked and what will it cost?”

**Intended answer** ₹750 and 45 minutes are the proposal for both tasks. With the conflict, only the hinge adjustment remains booked at ₹600 for 30 minutes. The handle work and extra charge are unapproved. Support can discuss a separate visit.

## 4. Work completion and payment · Customer

| Screen or action | English (en) | Hindi (hi) | Gujarati (gu) | Hinglish (hi-Latn) | Gujlish (gu-Latn) |
| --- | --- | --- | --- | --- | --- |
| Completed, payment pending | Work marked complete. Payment of {basePrice} is still pending. | काम पूरा दर्ज हो गया है। {basePrice} का भुगतान अभी बाकी है। | કામ પૂરું થયાનું નોંધાયું છે. {basePrice} ની ચુકવણી હજુ બાકી છે. | Kaam complete mark ho gaya hai. {basePrice} ki payment abhi pending hai. | Kaam complete tarike mark thayu chhe. {basePrice} nu payment haju pending chhe. |
| Pending action | Check payment status | भुगतान की स्थिति देखें | ચુકવણીની સ્થિતિ જુઓ | Payment status dekhein | Payment status juo |
| Verified payment recorded | Payment verified and recorded · {basePrice}. | {basePrice} का भुगतान जाँचकर दर्ज कर लिया गया है। | {basePrice} ની ચુકવણી ચકાસીને નોંધાઈ છે. | {basePrice} ki payment verify karke record ho gayi hai. | {basePrice} nu payment verify kari ne record thayu chhe. |
| Verified action | View payment record | भुगतान का रिकॉर्ड देखें | ચુકવણીની નોંધ જુઓ | Payment record dekhein | Payment record juo |

**Example renders (synthetic)**

- Work marked complete. Payment of ₹600 is still pending.
- Payment verified and recorded · ₹600.

**Ask** “Has ₹600 been recorded as paid on the first screen? What changes on the second?”

**Intended answer** The first screen records completion while payment is pending. The second shows the verified ₹600 payment record.

## 5. No-show or incomplete work · Customer

| Screen or action | English (en) | Hindi (hi) | Gujarati (gu) | Hinglish (hi-Latn) | Gujlish (gu-Latn) |
| --- | --- | --- | --- | --- | --- |
| Report reason: no-show | Partner didn't arrive | पार्टनर नहीं आए | પાર્ટનર આવ્યા નહીં | Partner nahi aaye | Partner na aavya |
| Report reason: incomplete work | Work is incomplete | काम अधूरा है | કામ અધૂરું છે | Kaam adhoora hai | Kaam adhuru chhe |
| Required reason | Select what happened before sending the report. | शिकायत भेजने से पहले चुनें कि क्या हुआ। | ફરિયાદ મોકલતા પહેલાં શું થયું તે પસંદ કરો. | Report bhejne se pehle chunein ki kya hua. | Report mokalta pehla shu thayu te pasand karo. |
| Send action | Send report to support | सहायता टीम को शिकायत भेजें | સહાય ટીમને ફરિયાદ મોકલો | Support ko report bhejein | Support ne report moklo |
| Offline attempt | You're offline. Your report wasn't sent. Connect to the internet and try again. | इंटरनेट कनेक्शन नहीं है। आपकी शिकायत नहीं भेजी गई। इंटरनेट से जुड़कर फिर कोशिश करें। | ઇન્ટરનેટ ચાલુ નથી. તમારી ફરિયાદ મોકલાઈ નથી. ઇન્ટરનેટ સાથે જોડાઈને ફરી પ્રયાસ કરો. | Internet connection nahi hai. Aapki report nahi bheji gayi. Internet se judkar phir koshish karein. | Internet connection nathi. Tamari report moklai nathi. Internet sathe jodai ne fari try karo. |
| Confirmed receipt | Support received your report. | सहायता टीम को आपकी शिकायत मिल गई है। | સહાય ટીમને તમારી ફરિયાદ મળી ગઈ છે. | Support ko aapki report mil gayi hai. | Support ne tamari report mali gai chhe. |

**Ask** “You tried to send a report offline. Has support received it? What would you do next?”

**Intended answer** The offline attempt did not send the report. Reconnect, retry and look for confirmation that support received it.

## Urgent safety exercise · Customer and partner

| Screen or action | English (en) | Hindi (hi) | Gujarati (gu) | Hinglish (hi-Latn) | Gujlish (gu-Latn) |
| --- | --- | --- | --- | --- | --- |
| Entry and heading | Urgent safety help | सुरक्षा के लिए तुरंत मदद | સલામતી માટે તાત્કાલિક મદદ | Safety ke liye turant madad | Safety mate tatkalik madad |
| Immediate danger | Stop the work if it is unsafe. If anyone is in immediate danger, get to safety if you can and call 112 in India. | अगर काम करना सुरक्षित नहीं है, तो काम रोक दें। अगर किसी को तुरंत खतरा है, तो अगर हो सके सुरक्षित जगह पर जाएँ और भारत में 112 पर कॉल करें। | કામ કરવું સલામત ન હોય તો કામ રોકો. જો કોઈને તાત્કાલિક જોખમ હોય, તો શક્ય હોય તો સુરક્ષિત જગ્યાએ જાઓ અને ભારતમાં 112 પર કૉલ કરો. | Agar kaam karna safe nahi hai, to kaam rok dein. Agar kisi ko turant khatra hai, to mumkin ho to safe jagah par jaayein aur India mein 112 par call karein. | Kaam karvu safe na hoy to kaam roko. Jo koine tatkalik jokham hoy, to shakya hoy to safe jagyae jao ane India ma 112 par call karo. |
| Incident follow-up | For immediate danger, call emergency services before contacting Ordelan. When you're safe and back online, you can report the incident to Ordelan. | तुरंत खतरा हो तो ऑर्डेलन से संपर्क करने से पहले आपातकालीन सेवा को कॉल करें। सुरक्षित होने और इंटरनेट दोबारा जुड़ने के बाद घटना की जानकारी ऑर्डेलन को दें। | તાત્કાલિક જોખમ હોય તો ઓર્ડેલાનનો સંપર્ક કરતાં પહેલાં ઇમરજન્સી સેવાને કૉલ કરો. સુરક્ષિત થયા પછી અને ઇન્ટરનેટ પાછું ચાલુ થાય ત્યારે ઓર્ડેલાનને ઘટનાની જાણ કરો. | Turant khatra ho to Ordelan se pehle emergency services ko call karein. Safe hone aur internet wapas aane ke baad Ordelan ko ghatna ki jaankari dein. | Tatkalik jokham hoy to Ordelan pehla emergency services ne call karo. Safe thai jao ane internet pachhu aave, tyare Ordelan ne ghatna ni jaan karo. |
| Return action | Back to previous screen | पिछली स्क्रीन पर लौटें | પાછલી સ્ક્રીન પર પાછા જાઓ | Pichhli screen par lautein | Pachhli screen par pachha jao |

Run the exercise alongside the support walkthrough. Participants read the guidance without placing a call. Human review of the localized safety copy is pending. [India Emergency Response Support System](https://www.mha.gov.in/emergency-response-support-system-erss)
