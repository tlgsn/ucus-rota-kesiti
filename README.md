# Uçuş Rota Kesiti

[![Testler](https://github.com/tlgsn/ucus-rota-kesiti/actions/workflows/test.yml/badge.svg)](https://github.com/tlgsn/ucus-rota-kesiti/actions/workflows/test.yml)

Haritada seçtiğiniz rota boyunca havanın dikey kesitini çizer: rüzgar, nem ve bulutluluk, türbülans, buzlanma. Kendi bilgisayarınızda çalışır ve tarayıcıda açılır.

> **Uçuş kararı için uygun değildir.** Gösterilenler model tahminidir; resmî havacılık ürünü değildir ve garantisi yoktur. Uçuş kararınızı resmî meteoroloji ürünlerine göre vermelisiniz. Türbülans ve buzlanma sonuçları henüz pilot raporlarıyla karşılaştırılmamıştır.

Bu proje Meteoroloji Genel Müdürlüğü (MGM) ile bağlantılı değildir. MGM'nin Helimet kesit ürünlerinden esinlenmiştir.

![Çanakkale > Gökçeada kesiti](docs/ekran.png)

## Kurulum

1. [Node.js](https://nodejs.org/)'in 20 veya daha yeni bir sürümünü kurunuz.
2. Bu sayfada **Code > Download ZIP** ile dosyaları indirip bir klasöre açınız.
3. Bu klasörde komut satırını açıp şu komutları yazınız:

   ```
   npm install
   npm start
   ```

4. Tarayıcınızda <http://127.0.0.1:3000> adresini açınız.

İnternet bağlantısı gerekir. İlk kesitte yaklaşık 5 MB ızgara dosyası indiği için işlem biraz daha uzun sürebilir. Programı kapatmak için komut satırında Ctrl+C'ye basınız.

## Kullanım

- Haritaya tıklayarak en az iki nokta koyabilir veya yer adı, ICAO kodu ya da koordinat yazabilirsiniz. Rota 5–1000 km arasında olabilir.
- Türkiye saatini, modeli (ICON-EU, GFS, ECMWF) ve tavanı seçtikten sonra **Oluştur**'a basınız.
- Seçtiğiniz saatin 1 saat öncesinden 4 saat sonrasına kadar kesitler gelir.
- Rotaya 40 km'den yakın meydanların METAR ve TAF'ı grafiklerin üstünde görünür. Güncel METAR yayımlamayan meydanların yalnız TAF'ı gelir.
- Türkiye için yayımlanan SIGMET'ler üstte listelenir; rotanın üzerindekiler kırmızı görünür.

### AIRMET ve GAMET neden yok?

Bu mesajları MGM yayımlar ve [kullanım şartları](https://www.mgm.gov.tr/site/yasal-uyari.aspx) içeriğin izinsiz kopyalanmasını ve yeniden yayımlanmasını yasaklar. Bu nedenle program MGM'den veri almaz. Resmî SIGMET, AIRMET ve GAMET için lütfen [MGM'nin rasat sayfasına](https://rasat.mgm.gov.tr/) bakınız.

## Ürünler

Her grafik rotanın yandan görünüşüdür: solda ilk nokta, sağda son nokta, aşağıdan yukarıya yükseklik (ft) yer alır. Koyu kahverengi alan rotanın tam altındaki arazidir. Kesik çizgili gölge ise rotanın 2 NM sağında ve solunda kalan en yüksek araziyi gösterir.

Grafiğin üzerinde fareyi gezdirdiğinizde o noktanın değerlerini görebilirsiniz. Büyük harita ekranda değilse köşede küçük bir harita açılır ve kırmızı nokta bulunduğunuz yeri gösterir.

![Fareyi gezdirince açılan değerler ve köşedeki küçük harita](docs/kucuk-harita.png)

Sağ üstteki **Büyüt** düğmesi veya çift tıklama grafiği pencerenin tamamına açar. Saatler arasında orada da geçiş yapabilir, Esc tuşuyla geri dönebilirsiniz.

![Büyütülmüş türbülans grafiği](docs/buyuk.png)

| Ürün | Ne gösterir? | Nasıl okunur? |
|---|---|---|
| **Rüzgar** | Her yükseklikteki rüzgarın hızı ve yönü | Mavi koyulaştıkça rüzgar kuvvetlenir. Rüzgar oklarında kısa çizgi 5, uzun çizgi 10, üçgen 50 kt'dir. İnce çizgiler sıcaklığı, kırmızı çizgi 0°C seviyesini gösterir |
| **Yer rüzgarı ve hamle** | Yerden 10 m yükseklikteki rüzgar ve önceki 1 saatin en yüksek hamlesi | Rüzgar ve türbülans grafiklerinin altındaki satırlarda yazar. `210/15`, 210 dereceden 15 kt demektir |
| **Bağıl nem ve bulutluluk** | Havanın neme ne kadar doygun olduğu ve buna göre beklenen bulutluluk | Yeşil koyulaştıkça nem artar. %70–90 parçalı (SCT), %90–95 çok bulutlu (BKN), %95 ve üstü kapalı (OVC) olarak yorumlanır |
| **Türbülans indeksi** | Rüzgarın yükseklikle ve yatayda değişiminden hesaplanan türbülans göstergesi; olasılık veya yüzde değildir | Açık kırmızı hafif, kırmızı orta, koyu kırmızı kuvvetli, siyaha yakın çok kuvvetli. "Mekanik" satırı, yer rüzgarının arazi üzerinde oluşturabileceği türbülansı gösterir |
| **Bulut oranı ve yağış** | O yükseklikte havanın yüzde kaçının bulutla kaplı olduğu | Mor-mavi koyulaştıkça bulut artar. Alttaki satır önceki 1 saatin yağışıdır (mm) |
| **Buzlanma koşulu** | Buzlanmaya elverişli yerler: sıcaklık -1 ile -15°C arasında ve nem %70'in üstünde | Mor koyulaştıkça nem artar. Buzlanma tahmini değil, koşulun oluştuğu yerdir |
| **Düşey hareket** | Havanın yükselme veya alçalma hızı (cm/s) | Kırmızı yükselen, mavi alçalan havadır. Yükselen hava bulutu ve buzlanmayı artırabilir |
| **Diverjans** | Havanın bir yerde toplanması veya oradan dağılması | Mavi toplanma (konverjans), kırmızı dağılmadır (diverjans). Yere yakın toplanan hava yükselir |
| **METAR / TAF** | Rotaya yakın meydanların son gözlemi ve meydan tahmini | Asıl metin gösterilir, saatler UTC'dir. "Açıklama"ya bastığınızda her kodun Türkçe karşılığı Türkiye saatiyle açılır |
| **SIGMET** | Şiddetli türbülans, buzlanma, oraj gibi uçuş için tehlikeli hava uyarıları | Rotanın üzerindeki kırmızı görünür. Liste NOAA'dan gelir ve eksik olabilir |

## Bilinen sınırlar

- Türbülans indeksi (Ellrod–Knapp) yüksek irtifa için geliştirilmiştir, 5.000 ft altında genelde yüksek çıkar. Oraj, termik ve dağ dalgası türbülansını göstermez.
- Buzlanma, nem ve sıcaklığa dayalı basit bir kuraldır.
- Hamle yalnız yer (10 m) için vardır.
- Arazi 90 m'lik ızgaradan gelir. Gerçek zirveler gösterilenden yüksek olabilir; direk, tel ve bina gibi engeller gösterilmez.
- Gölgeli arazi yalnız rotanın 2 NM sağını ve solunu kapsar. Rotadan daha fazla ayrıldığınızda daha yüksek arazi olabilir.
- Uyarı eşleştirmesi yalnız alana bakar, yüksekliğe bakmaz. SIGMET listesinin boş olması uyarı olmadığı anlamına gelmez.

## Veri kaynakları

| Veri | Kaynak |
|---|---|
| Hava modelleri (DWD ICON-EU, NOAA GFS, ECMWF IFS) | [Open-Meteo](https://open-meteo.com/) açık arşivi, CC BY 4.0. Arşive ulaşılamazsa Open-Meteo API'si; ücretsiz kullanımı ticari olmayan işler içindir |
| Arazi | Copernicus DEM GLO-90 |
| METAR, TAF, SIGMET | [aviationweather.gov](https://aviationweather.gov/) (NOAA) |
| Harita ve `public/yerler.json` | © [OpenStreetMap](https://www.openstreetmap.org/copyright) katkıcıları, ODbL |

## Geliştirme

Testleri `npm test` ile çalıştırabilirsiniz. Sunucunun adresini `PORT` ve `HOST` ortam değişkenleriyle değiştirebilirsiniz. Testler her yüklemede GitHub üzerinde de çalışır.

## Lisans

Kod [GPL-2.0](LICENSE) ile lisanslıdır: kodu kullanabilir, değiştirebilir ve dağıtabilirsiniz. Dağıttığınız sürümün kaynak kodunu da aynı lisansla paylaşmanız gerekir.

`public/yerler.json` OpenStreetMap verisinden üretilmiştir ve [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) ile lisanslıdır.
