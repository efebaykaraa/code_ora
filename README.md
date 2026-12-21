# OpenRaster Viewer

OpenRaster (`.ora`) dosyalarını VS Code'da katmanlarıyla birlikte açar. Katman görünürlüğü ve yakınlaştırma yalnızca önizlemeyi etkiler.

## Kurulum

VS Code'da **Extensions: Install from VSIX…** komutuyla `openraster-viewer-0.1.0.vsix` dosyasını seçin. Komut satırından da kurabilirsiniz.

```sh
code --install-extension openraster-viewer-0.1.0.vsix
```

Bir `.ora` dosyası açtığınızda görüntüleyici varsayılan olarak kullanılır. Gerekirse sekmeye sağ tıklayıp **Reopen Editor With… → OpenRaster Viewer** seçin.

## Kullanım

- Katmanın veya grubun görünürlüğünü göz düğmesiyle değiştirin. Bir öğeyi tek başına incelemek için yanındaki **◉** düğmesine basın.
- **Sıfırla** dosyadaki görünürlük ayarlarına döner. **Birleşik** dosyanın gömülü PNG önizlemesini gösterir.
- **Sığdır**, **−**, **+** ve yüzde düğmesiyle görüntüyü ölçeklendirin. `Ctrl` veya `Cmd` ve fare tekerleği ile imlecin konumuna doğru yakınlaşın. Yüzde düğmesi görüntüyü %100 boyutuna getirir.
- Damalı düğme saydamlık zeminini, **Katmanlar** düğmesi yan paneli açıp kapatır.

PNG katmanları için iç içe gruplar, katman konumları, opaklık ve OpenRaster karışım kipleri desteklenir. SVG, metin ya da uygulamaya özgü uzantılar içeren dosyalarda **Birleşik** seçeneği kaydedilmiş son görüntüyü gösterebilir. Arşiv üst sınırı 96 MiB, tuval üst sınırı 24 megapiksel ve tek kenar üst sınırı 16.384 pikseldir.

## Geliştirme

```sh
npm ci
npm run check
```

Projeyi VS Code'da açıp **F5** ile Extension Development Host'u başlatın. Paketi yeniden oluşturmak için `npx @vscode/vsce package --allow-missing-repository` komutunu kullanın.

- [OpenRaster katman belirtimi](https://www.openraster.org/baseline/layer-stack-spec.html)
- [VS Code Custom Editor API](https://code.visualstudio.com/api/extension-guides/custom-editors)
